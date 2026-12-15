/**
 * Boot hooks (Node runtime only):
 * 1. Stamp every incoming request with its TCP peer address (x-obelisk-peer, overwriting whatever a
 *    client sent), so lib/forwarded.ts can believe X-Forwarded-* only from OBELISK_TRUSTED_PROXIES.
 * 2. Open the database (runs migrations) and, while no passkey exists, print the setup link. When
 *    OBELISK_SETUP_TOKEN is empty a token is generated for this process and printed.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const http = await import("node:http");
  const { PEER_HEADER } = await import("./lib/forwarded");
  const proto = http.Server.prototype as unknown as { emit: (ev: string, ...a: unknown[]) => boolean; __obeliskPeer?: boolean };
  if (!proto.__obeliskPeer) {
    const emit = proto.emit;
    proto.emit = function (this: unknown, ev: string, ...a: unknown[]) {
      if (ev === "request") {
        const req = a[0] as import("node:http").IncomingMessage;
        req.headers[PEER_HEADER] = req.socket?.remoteAddress ?? "";
      }
      return emit.call(this, ev, ...a);
    };
    proto.__obeliskPeer = true;
  }
  try {
    const { openDb } = await import("@obelisk/backends");
    const { setupToken, publicOrigin, SETUP_TTL_SEC } = await import("./lib/config");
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
