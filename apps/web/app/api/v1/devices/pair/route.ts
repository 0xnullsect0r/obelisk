import QRCode from "qrcode";
import { json, nocache, route } from "@/lib/api";
import { token } from "@/lib/tokens";
import { createPairingCode } from "@/lib/devices";

/** Owner only: a 5-minute pairing code and the QR of obelisk://pair?url=…&code=… */
export const POST = route({ auth: "owner", limit: ["pair", 20, 300] }, async () => {
  const p = createPairingCode();
  const qr = await QRCode.toString(p.url, { type: "svg", margin: 2, errorCorrectionLevel: "M", color: { dark: token("ink"), light: token("qr-paper") } });
  return json({ code: p.code, url: p.url, qr, expiresAt: p.expiresAt }, { status: 201, headers: nocache });
});
