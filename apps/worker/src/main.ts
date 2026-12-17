// obelisk-worker entry: `preseed` (compose init one-shot), `provision` (one run, prints steps), `run` (daemon).
import { openDb } from "@obelisk/backends";
import { preseed } from "./preseed.ts";
import { provision } from "./provision.ts";
import { startServers } from "./server.ts";
import { clientCount, emit } from "./events.ts";
import { downloads, syncForwardedPort, vpnState } from "./downloads.ts";
import { pollArm, postProcess } from "./discs.ts";
import { scanImports } from "./imports.ts";
import { resumeOffline } from "./offline.ts";
import { checkUpdates } from "./updates.ts";
import { hostd } from "@obelisk/backends";
import { log } from "./util.ts";

const every = (ms: number, fn: () => Promise<unknown>) => {
  let busy = false;
  setInterval(() => { if (busy) return; busy = true; fn().catch((e) => log("tick", (e as Error).message)).finally(() => { busy = false; }); }, ms);
};

async function run() {
  openDb();
  startServers();
  resumeOffline();
  // Provision at boot (idempotent), then again hourly so drift gets repaired.
  void provision();
  every(3_600_000, () => provision());
  every(3_000, async () => { if (clientCount()) emit("downloads", { items: await downloads(), vpn: await vpnState() }); });
  every(5_000, pollArm);
  every(30_000, syncForwardedPort);
  setTimeout(() => void checkUpdates().catch((e) => log("update check", e.message)), 120_000);
  every(12 * 3_600_000, checkUpdates);
  every(60_000, scanImports);
  every(300_000, postProcess);
  every(30_000, async () => { if (clientCount()) emit("health", { services: (await hostd<{ containers: unknown[] }>("GET", "/status")).containers }); });
}

const cmd = process.argv[2] ?? "run";
if (cmd === "preseed") await preseed();
else if (cmd === "provision") {
  openDb();
  const steps = await provision();
  console.log(JSON.stringify(steps, null, 1));
  process.exit(steps.some((s) => s.status === "error") ? 1 : 0);
} else if (cmd === "run") await run();
else { console.error("usage: main.ts preseed|provision|run"); process.exit(2); }
