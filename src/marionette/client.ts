import { connect, type Socket } from "node:net";
import { encodeFrame, FrameDecoder } from "./frames.ts";

interface Pending {
  resolve(result: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

/** An error reported by Firefox in reply to a command. */
export class MarionetteError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "MarionetteError";
    this.code = code;
  }
}

/**
 * A client for Firefox's Marionette protocol, version 3. A request is
 * `[0, id, name, params]` and its reply is `[1, id, error, result]`.
 */
export class MarionetteClient {
  readonly #socket: Socket;
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;

  private constructor(socket: Socket) {
    this.#socket = socket;
  }

  /** Connects and waits for the server's greeting. */
  static connect(port: number, host = "127.0.0.1"): Promise<MarionetteClient> {
    return new Promise((resolve, reject) => {
      const socket = connect({ port, host });
      const decoder = new FrameDecoder();
      let client: MarionetteClient | undefined;
      const fail = (error: Error) => {
        socket.destroy();
        if (client) client.#rejectAll(error);
        else reject(error);
      };
      socket.on("data", (chunk: Buffer) => {
        let messages: unknown[];
        try {
          messages = decoder.push(chunk);
        } catch (error) {
          fail(error as Error);
          return;
        }
        for (const message of messages) {
          if (client) {
            client.#receive(message);
          } else if ((message as { marionetteProtocol?: unknown }).marionetteProtocol === 3) {
            client = new MarionetteClient(socket);
            resolve(client);
          } else {
            fail(new Error(`Unexpected Marionette greeting: ${JSON.stringify(message)}`));
          }
        }
      });
      socket.on("error", fail);
      socket.on("close", () => fail(new Error("The Marionette connection closed.")));
    });
  }

  send(name: string, params: Record<string, unknown> = {}, timeoutMs = 60_000): Promise<unknown> {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`Marionette command ${name} got no reply within ${timeoutMs} ms.`));
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      this.#socket.write(encodeFrame([0, id, name, params]));
    });
  }

  async newSession(): Promise<void> {
    await this.send("WebDriver:NewSession", { capabilities: {} });
  }

  /** Makes later scripts run in the browser UI rather than in web content. */
  async useChromeContext(): Promise<void> {
    await this.send("Marionette:SetContext", { value: "chrome" });
  }

  /**
   * Runs `fn` inside Firefox with JSON-serialisable `args` and returns its
   * JSON-serialisable result, awaited if it is a promise. Only the function's
   * source is sent, so it must not use anything from the scope it was written in.
   */
  async executeScript<Args extends unknown[], Result>(
    fn: (...args: Args) => Result,
    args: Args,
    timeoutMs = 60_000,
  ): Promise<Awaited<Result>> {
    const reply = await this.send(
      "WebDriver:ExecuteScript",
      { script: `return (${fn.toString()})(...arguments);`, args, scriptTimeout: timeoutMs },
      timeoutMs + 5_000,
    );
    return (reply as { value: Awaited<Result> }).value;
  }

  /** Asks Firefox to quit and closes the connection. */
  async quit(): Promise<void> {
    try {
      await this.send("Marionette:Quit", { flags: ["eForceQuit"] });
    } catch (error) {
      // Firefox may close the connection before its reply arrives.
      if (!this.#socket.destroyed) throw error;
    }
    this.#socket.destroy();
  }

  #receive(message: unknown): void {
    if (!Array.isArray(message) || message[0] !== 1) return;
    const [, id, error, result] = message as [
      number,
      number,
      { error: string; message: string } | null,
      unknown,
    ];
    const pending = this.#pending.get(id);
    if (!pending) return;
    this.#pending.delete(id);
    clearTimeout(pending.timer);
    if (error) pending.reject(new MarionetteError(error.error, error.message));
    else pending.resolve(result);
  }

  #rejectAll(error: Error): void {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.#pending.clear();
  }
}
