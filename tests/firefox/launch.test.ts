import { describe, expect, it } from "vitest";
import { descendantsOf, parseProcessTable } from "../../src/firefox/launch.ts";

describe("descendantsOf", () => {
  const table = [
    { pid: 10, parentPid: 1, commandLine: "launcher" },
    { pid: 11, parentPid: 10, commandLine: "browser" },
    { pid: 12, parentPid: 11, commandLine: "content" },
    { pid: 13, parentPid: 11, commandLine: "gpu" },
    { pid: 20, parentPid: 1, commandLine: "another launcher" },
    { pid: 21, parentPid: 20, commandLine: "another browser" },
  ];

  it("finds the processes started by a process and by those, but not the process itself", () => {
    expect(descendantsOf(10, table).map((each) => each.pid)).toEqual([11, 12, 13]);
  });

  it("finds those of a process that has already ended", () => {
    const launcherEnded = table.filter((each) => each.pid !== 10);
    expect(descendantsOf(10, launcherEnded).map((each) => each.pid)).toEqual([11, 12, 13]);
  });

  it("finds none for a process that started nothing", () => {
    expect(descendantsOf(13, table)).toEqual([]);
  });

  it("ends where parent ids form a loop", () => {
    const loop = [
      { pid: 30, parentPid: 31, commandLine: "a" },
      { pid: 31, parentPid: 30, commandLine: "b" },
    ];
    expect(descendantsOf(30, loop).map((each) => each.pid)).toEqual([31]);
  });
});

describe("parseProcessTable", () => {
  it("reads what PowerShell writes for several processes", () => {
    const json = JSON.stringify([
      { ProcessId: 4, ParentProcessId: 0, CommandLine: null },
      { ProcessId: 11, ParentProcessId: 10, CommandLine: "firefox.exe -contentproc" },
    ]);
    expect(parseProcessTable(json)).toEqual([
      { pid: 4, parentPid: 0, commandLine: "" },
      { pid: 11, parentPid: 10, commandLine: "firefox.exe -contentproc" },
    ]);
  });

  it("reads what PowerShell writes for a single process", () => {
    const json = JSON.stringify({ ProcessId: 11, ParentProcessId: 10, CommandLine: "firefox.exe" });
    expect(parseProcessTable(json)).toEqual([
      { pid: 11, parentPid: 10, commandLine: "firefox.exe" },
    ]);
  });

  it("refuses what is not a list of processes", () => {
    expect(() => parseProcessTable('[{"ProcessId":"11"}]')).toThrow("process");
    expect(() => parseProcessTable("")).toThrow();
  });
});
