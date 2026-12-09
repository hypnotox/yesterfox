import { describe, expect, it } from "vitest";
import { parseProcessTable, parseProcessText, runningFrom } from "../../src/firefox/launch.ts";

describe("runningFrom on Windows", () => {
  const build = String.raw`D:\a\yf\.cache\firefox-161.0-win32\core`;
  const exe = (name: string) => `${build}\\${name}`;
  // The launcher (10) and the browser it started (11) have both ended; what
  // the browser started still names it as its parent.
  const table = [
    { pid: 4, parentPid: 0, executable: undefined, commandLine: "" },
    {
      pid: 12,
      parentPid: 11,
      executable: exe("firefox.exe"),
      commandLine: `"${exe("firefox.exe")}" -contentproc`,
    },
    {
      pid: 13,
      parentPid: 11,
      executable: exe("firefox.exe"),
      commandLine: `"${exe("firefox.exe")}" -contentproc gpu`,
    },
    {
      pid: 14,
      parentPid: 1,
      executable: exe("crashhelper.exe"),
      commandLine: "crashhelper.exe 11",
    },
    // An unrelated process that was given the launcher's id again.
    {
      pid: 10,
      parentPid: 1,
      executable: String.raw`C:\Windows\notepad.exe`,
      commandLine: "notepad",
    },
    {
      pid: 20,
      parentPid: 10,
      executable: String.raw`C:\Windows\conhost.exe`,
      commandLine: "conhost",
    },
  ];

  it("finds every process of the build, also those whose parent and its parent have ended", () => {
    expect(runningFrom([build], "win32", table).map((each) => each.pid)).toEqual([12, 13, 14]);
  });

  it("compares the folder as Windows does, without regard to case", () => {
    expect(runningFrom([build.toUpperCase()], "win32", table)).toHaveLength(3);
  });

  it("goes by the command line where the system lists no file", () => {
    const unlisted = [
      {
        pid: 12,
        parentPid: 11,
        executable: undefined,
        commandLine: `"${exe("firefox.exe")}" -contentproc`,
      },
    ];
    expect(runningFrom([build], "win32", unlisted)).toHaveLength(1);
  });
});

describe("runningFrom on Linux and macOS", () => {
  const build = "/w/.cache/firefox-161.0-linux/firefox";
  const table = [
    { pid: 1, parentPid: 0, executable: undefined, commandLine: "/sbin/init" },
    {
      pid: 12,
      parentPid: 1,
      executable: undefined,
      commandLine: `${build}/firefox-bin -contentproc -parentPid 11`,
    },
    {
      pid: 13,
      parentPid: 1,
      executable: undefined,
      commandLine: "/w/.cache/firefox-161.0-linux/firefox-old/firefox",
    },
    {
      pid: 14,
      parentPid: 1,
      executable: undefined,
      commandLine: `node verify.ts ${build}/firefox`,
    },
  ];

  it("finds the processes whose program lies in the build's folder, whoever their parent is", () => {
    expect(runningFrom([build], "linux", table).map((each) => each.pid)).toEqual([12]);
  });

  it("does not take a folder for the start of a longer name", () => {
    expect(runningFrom(["/w/.cache/firefox-161.0-linux/firefo"], "darwin", table)).toEqual([]);
  });
});

describe("parseProcessText", () => {
  it("reads what ps writes for its process id, parent id, and command line", () => {
    const text =
      "    1     0 /sbin/init splash\n  412     1 /opt/Firefox.app/Contents/MacOS/firefox -foreground\n";
    expect(parseProcessText(text)).toEqual([
      { pid: 1, parentPid: 0, executable: undefined, commandLine: "/sbin/init splash" },
      {
        pid: 412,
        parentPid: 1,
        executable: undefined,
        commandLine: "/opt/Firefox.app/Contents/MacOS/firefox -foreground",
      },
    ]);
  });

  it("refuses a line that is not a process", () => {
    expect(() => parseProcessText("PID PPID ARGS\n")).toThrow("process");
  });
});

describe("parseProcessTable", () => {
  it("reads what PowerShell writes for several processes", () => {
    const json = JSON.stringify([
      { ProcessId: 4, ParentProcessId: 0, ExecutablePath: null, CommandLine: null },
      {
        ProcessId: 11,
        ParentProcessId: 10,
        ExecutablePath: "C:\\ff\\firefox.exe",
        CommandLine: "firefox.exe -contentproc",
      },
    ]);
    expect(parseProcessTable(json)).toEqual([
      { pid: 4, parentPid: 0, executable: undefined, commandLine: "" },
      {
        pid: 11,
        parentPid: 10,
        executable: "C:\\ff\\firefox.exe",
        commandLine: "firefox.exe -contentproc",
      },
    ]);
  });

  it("reads what PowerShell writes for a single process", () => {
    const json = JSON.stringify({ ProcessId: 11, ParentProcessId: 10, CommandLine: "firefox.exe" });
    expect(parseProcessTable(json)).toEqual([
      { pid: 11, parentPid: 10, executable: undefined, commandLine: "firefox.exe" },
    ]);
  });

  it("refuses what is not a list of processes", () => {
    expect(() => parseProcessTable('[{"ProcessId":"11"}]')).toThrow("process");
    expect(() => parseProcessTable("")).toThrow();
  });
});
