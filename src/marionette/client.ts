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
  #closed: Error | undefined;
  #scriptTimeoutMs = 30_000;

  private constructor(socket: Socket) {
    this.#socket = socket;
  }

  /** Connects and waits up to `timeoutMs` for the server's greeting. */
  static connect(port: number, host = "127.0.0.1", timeoutMs = 30_000): Promise<MarionetteClient> {
    return new Promise((resolve, reject) => {
      const socket = connect({ port, host });
      const decoder = new FrameDecoder();
      let client: MarionetteClient | undefined;
      const fail = (error: Error) => {
        clearTimeout(greetingTimer);
        socket.destroy();
        if (client) client.#close(error);
        else reject(error);
      };
      const greetingTimer = setTimeout(
        () => fail(new Error(`Marionette sent no greeting within ${timeoutMs} ms.`)),
        timeoutMs,
      );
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
            clearTimeout(greetingTimer);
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
    if (this.#closed) return Promise.reject(this.#closed);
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

  /** Starts a session in which one script may run for up to `scriptTimeoutMs`. */
  async newSession(scriptTimeoutMs: number): Promise<void> {
    await this.send("WebDriver:NewSession", { capabilities: {} });
    await this.send("WebDriver:SetTimeouts", { script: scriptTimeoutMs });
    this.#scriptTimeoutMs = scriptTimeoutMs;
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
  ): Promise<Awaited<Result>> {
    const reply = await this.send(
      "WebDriver:ExecuteScript",
      { script: `return (${fn.toString()})(...arguments);`, args },
      // Firefox ends the script at the session's script timeout and says so.
      this.#scriptTimeoutMs + 10_000,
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
    this.#close(new Error("The Marionette connection was closed after quitting."));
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

  /** Fails every command that is waiting and every later one. */
  #close(error: Error): void {
    this.#closed ??= error;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.#pending.clear();
  }
}
