// Marionette frames each JSON message as `<UTF-8 byte length>:<json>`.

const COLON = 0x3a;
const MAX_PREFIX_DIGITS = 10;

export function encodeFrame(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  return Buffer.concat([Buffer.from(`${body.length}:`, "ascii"), body]);
}

/** Reassembles messages from a byte stream that may split or join frames anywhere. */
export class FrameDecoder {
  #buffer: Buffer = Buffer.alloc(0);

  /** Adds received bytes and returns every message they complete. */
  push(chunk: Uint8Array): unknown[] {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    const messages: unknown[] = [];
    for (;;) {
      const colon = this.#buffer.indexOf(COLON);
      const prefix = this.#buffer.toString("latin1", 0, colon === -1 ? undefined : colon);
      if (!/^\d*$/.test(prefix) || prefix.length > MAX_PREFIX_DIGITS || colon === 0) {
        throw new Error(`Invalid Marionette frame length prefix: ${JSON.stringify(prefix)}`);
      }
      if (colon === -1) break;
      const end = colon + 1 + Number(prefix);
      if (this.#buffer.length < end) break;
      messages.push(JSON.parse(this.#buffer.toString("utf8", colon + 1, end)));
      this.#buffer = this.#buffer.subarray(end);
    }
    return messages;
  }
}
