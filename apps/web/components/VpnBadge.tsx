import type { VpnState } from "@/lib/types";

/** VPN state, always in words: a clear "VPN off" when downloads go out directly. */
export function VpnBadge({ vpn }: { vpn: VpnState | null | undefined }) {
  if (!vpn) return <span className="chip">VPN unknown</span>;
  if (!vpn.on) return <span className="chip chip-danger" data-testid="vpn-badge">VPN off</span>;
  if (vpn.healthy === false) return <span className="chip chip-danger" data-testid="vpn-badge">VPN on · not connected</span>;
  return (
    <span className="chip chip-ok" data-testid="vpn-badge">
      VPN on{vpn.publicIp ? ` · ${vpn.publicIp}` : ""}
      {vpn.country ? ` · ${vpn.country}` : ""}
      {vpn.forwardedPort ? ` · port ${vpn.forwardedPort}` : ""}
    </span>
  );
}
