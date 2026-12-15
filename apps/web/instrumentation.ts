/**
 * Boot hooks (Node runtime only):
 * 1. Stamp every incoming request with its TCP peer address (x-obelisk-peer, overwriting whatever a
 *    client sent), so lib/forwarded.ts can believe X-Forwarded-* only from OBELISK_TRUSTED_PROXIES.
 * 2. Open the database (runs migrations) and, while no passkey exists, print the setup link. When
 *    OBELISK_SETUP_TOKEN is empty a token is generated for this process and printed.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./lib/boot")).boot();
}
