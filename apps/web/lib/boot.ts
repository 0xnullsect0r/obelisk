import http from "node:http";
import { openDb } from "@obelisk/backends";
import { PEER_HEADER } from "./forwarded";
import { publicOrigin, setupToken, SETUP_TTL_SEC } from "./config";

/** Node-runtime boot (instrumentation.ts). */
export async function boot() {
  const proto = http.Server.prototype as unknown as { emit: (ev: string, ...a: unknown[]) => boolean; __obeliskPeer?: boolean };
  if (!proto.__obeliskPeer) {
    const emit = proto.emit;
    proto.emit = function (this: unknown, ev: string, ...a: unknown[]) {
      if (ev === "request") {
        const req = a[0] as http.IncomingMessage;
        req.headers[PEER_HEADER] = req.socket?.remoteAddress ?? "";
      }
      return emit.call(this, ev, ...a);
    };
    proto.__obeliskPeer = true;
  }
  try {
    const n = (openDb().prepare("SELECT COUNT(*) AS n FROM passkeys").get() as { n: number }).n;
    if (n === 0) {
      const s = setupToken();
      const left = Math.max(0, Math.round((s.issued + SETUP_TTL_SEC - Date.now() / 1000) / 60));
      if (s.generated) console.log(`[obelisk] first run: open ${publicOrigin()}/setup?token=${s.token} within ${left} minutes to register the owner passkey`);
      else console.log(`[obelisk] first run: setup is open for ${left} more minutes with OBELISK_SETUP_TOKEN (/setup?token=…)`);
    }
  } catch (e) {
    console.error("[obelisk] database not ready:", (e as Error).message);
  }
}
