import { describe, expect, it } from "vitest";
import { encodeFrame, FrameDecoder } from "../../src/marionette/frames.ts";

describe("encodeFrame", () => {
  it("prefixes the JSON with its length in bytes, not characters", () => {
    expect(encodeFrame(["é"]).toString("utf8")).toBe('6:["é"]');
  });
});

describe("FrameDecoder", () => {
  const messages = [
    { marionetteProtocol: 3 },
    [1, 1, null, { value: "Größe ✓" }],
    [1, 2, null, {}],
  ];
  const stream = Buffer.concat(messages.map(encodeFrame));

  it("decodes several frames that arrive in one chunk", () => {
    expect(new FrameDecoder().push(stream)).toEqual(messages);
  });

  it("decodes the same messages wherever the stream is split", () => {
    for (let split = 0; split <= stream.length; split++) {
      const decoder = new FrameDecoder();
      const decoded = [
        ...decoder.push(stream.subarray(0, split)),
        ...decoder.push(stream.subarray(split)),
      ];
      expect(decoded, `split at byte ${split}`).toEqual(messages);
    }
  });

  it("decodes a stream that arrives one byte at a time", () => {
    const decoder = new FrameDecoder();
    const decoded = [...stream].flatMap((byte) => decoder.push(Uint8Array.of(byte)));
    expect(decoded).toEqual(messages);
  });

  it("rejects data that does not start with a length prefix", () => {
    expect(() => new FrameDecoder().push(Buffer.from('{"not":"framed"}'))).toThrow(/length prefix/);
    expect(() => new FrameDecoder().push(Buffer.from(":{}"))).toThrow(/length prefix/);
  });
});
