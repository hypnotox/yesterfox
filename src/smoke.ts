// Smoke test: can this machine run the pinned Proton reference build headless
// and measure its UI, and does the Nova pref still switch designs there?

import { join } from "node:path";
import { installBuild } from "./firefox/install.ts";
import { launchFirefox } from "./firefox/launch.ts";
import { currentPlatform, REFERENCE_BUILD } from "./firefox/pins.ts";
import { MarionetteClient } from "./marionette/client.ts";

// Provided by Firefox to scripts that run in the browser UI.
declare const Services: {
  prefs: { getBoolPref(name: string): boolean };
  appinfo: { version: string; appBuildID: string; OS: string };
};

type TabMeasurement = ReturnType<typeof measureSelectedTab>;

/** Runs inside Firefox, in the browser window. */
function measureSelectedTab() {
  const background = document.querySelector(".tabbrowser-tab[selected] .tab-background");
  if (!background) return null;
  const style = getComputedStyle(background);
  return {
    novaEnabled: Services.prefs.getBoolPref("browser.nova.enabled"),
    version: Services.appinfo.version,
    buildId: Services.appinfo.appBuildID,
    os: Services.appinfo.OS,
    borderRadius: style.borderTopLeftRadius,
    marginBlockStart: style.marginBlockStart,
    height: background.getBoundingClientRect().height,
  };
}

async function measure(binary: string, novaEnabled: boolean): Promise<TabMeasurement> {
  const firefox = await launchFirefox({
    binary,
    platform: currentPlatform(),
    prefs: { "browser.nova.enabled": novaEnabled },
  });
  try {
    const client = await MarionetteClient.connect(firefox.marionettePort);
    await client.newSession();
    await client.useChromeContext();
    const measurement = await client.executeScript(measureSelectedTab);
    await client.quit();
    return measurement;
  } catch (error) {
    console.error(`--- Firefox output ---\n${firefox.output()}`);
    throw error;
  } finally {
    await firefox.stop();
  }
}

const platform = currentPlatform();
const pin = REFERENCE_BUILD[platform];
const binary = await installBuild(pin, platform, join(import.meta.dirname, "..", ".cache"));

const novaOff = await measure(binary, false);
const novaOn = await measure(binary, true);
console.log(JSON.stringify({ platform, novaOff, novaOn }, null, 2));

const problems: string[] = [];
if (!novaOff || !novaOn) {
  problems.push("The selected tab's background element was not found.");
} else {
  if (novaOff.version !== pin.version) {
    problems.push(`Expected Firefox ${pin.version}, measured ${novaOff.version}.`);
  }
  if (novaOff.novaEnabled || !novaOn.novaEnabled) {
    problems.push("Firefox did not honour the browser.nova.enabled pref.");
  }
  const look = (m: NonNullable<TabMeasurement>) =>
    [m.borderRadius, m.marginBlockStart, m.height].join(" ");
  if (look(novaOff) === look(novaOn)) {
    problems.push("The Nova pref did not change the measured tab.");
  }
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
