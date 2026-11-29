import { createServer, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { MarionetteClient, MarionetteError } from "../../src/marionette/client.ts";
import { encodeFrame, FrameDecoder } from "../../src/marionette/frames.ts";

type Request = [number, number, string, Record<string, unknown>];
const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A server that greets like Marionette (or not at all, for `null`) and hands each request to `onRequest`. */
async function fakeMarionette(
  onRequest: (request: Request, socket: Socket) => void,
  greeting: unknown = { applicationType: "gecko", marionetteProtocol: 3 },
): Promise<number> {
  const server = createServer((socket) => {
    closers.push(() => socket.destroy());
    const decoder = new FrameDecoder();
    if (greeting !== null) socket.write(encodeFrame(greeting));
    socket.on("data", (chunk: Buffer) => {
      for (const message of decoder.push(chunk)) onRequest(message as Request, socket);
    });
  });
  closers.push(() => server.close());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as { port: number }).port;
}

describe("MarionetteClient", () => {
  it("pairs each reply with its command, whatever order they arrive in", async () => {
    const held: Request[] = [];
    const port = await fakeMarionette((request, socket) => {
      held.push(request);
      if (held.length < 2) return;
      for (const [, id, name] of held.reverse()) socket.write(encodeFrame([1, id, null, { name }]));
    });
    const client = await MarionetteClient.connect(port);
    const replies = await Promise.all([client.send("first"), client.send("second")]);
    expect(replies).toEqual([{ name: "first" }, { name: "second" }]);
  });

  it("rejects a command that Firefox answers with an error", async () => {
    const port = await fakeMarionette(([, id], socket) => {
      socket.write(encodeFrame([1, id, { error: "script timeout", message: "Timed out" }, null]));
    });
    const client = await MarionetteClient.connect(port);
    const failure = await client.send("WebDriver:ExecuteScript").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MarionetteError);
    expect((failure as MarionetteError).code).toBe("script timeout");
  });

  it("fails waiting and later commands at once when the connection closes", async () => {
    const port = await fakeMarionette((_request, socket) => socket.destroy());
    const client = await MarionetteClient.connect(port);
    await expect(client.send("first")).rejects.toThrow(/connection closed/);
    const start = Date.now();
    await expect(client.send("second", {}, 60_000)).rejects.toThrow(/connection closed/);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("gives up when no greeting arrives", async () => {
    const port = await fakeMarionette(() => {}, null);
    await expect(MarionetteClient.connect(port, "127.0.0.1", 50)).rejects.toThrow(/no greeting/);
  });

  it("refuses a server that does not speak protocol 3", async () => {
    const port = await fakeMarionette(() => {}, { marionetteProtocol: 2 });
    await expect(MarionetteClient.connect(port)).rejects.toThrow(/greeting/);
  });
});
