import { describe, expect, it } from "vitest";
import { SCENES } from "../../src/firefox/scenes.ts";
import { allEnded } from "../../src/firefox/session.ts";

describe("SCENES", () => {
  it("has the idle window and scenes whose scripts can be sent as source", () => {
    expect(SCENES.idle).toBeUndefined();
    for (const [name, scene] of Object.entries(SCENES)) {
      if (!scene) continue;
      // What Firefox is sent: the function's source as an expression.
      expect(() => new Function(`return (${scene.open.toString()});`), name).not.toThrow();
    }
  });
});

describe("allEnded", () => {
  it("gives the results in order", async () => {
    expect(await allEnded([Promise.resolve(1), Promise.resolve("two")])).toEqual([1, "two"]);
  });

  it("fails with the first failure, and only once everything has ended", async () => {
    let ended = false;
    const slow = new Promise<void>((resolve) =>
      setTimeout(() => {
        ended = true;
        resolve();
      }, 20),
    );
    await expect(allEnded([Promise.reject(new Error("first")), slow])).rejects.toThrow("first");
    expect(ended).toBe(true);
  });
});
