// Backend locations + credentials, all from the environment (/opt/obelisk/.env). Server-side only.
const env = (k: string, d?: string): string => {
  const v = process.env[k] ?? d;
  if (v === undefined) throw new Error(`missing env ${k}`);
  return v;
};
const opt = (k: string): string | undefined => process.env[k] || undefined;

export const backends = {
  jellyfin: () => ({ url: env("JELLYFIN_URL", "http://jellyfin:8096"), adminUser: env("JELLYFIN_ADMIN_USER", "obelisk-admin"), adminPassword: env("JELLYFIN_ADMIN_PASSWORD"), ownerUser: env("JELLYFIN_OWNER_USER", "owner"), ownerPassword: env("JELLYFIN_OWNER_PASSWORD") }),
  sonarr: () => ({ url: env("SONARR_URL", "http://sonarr:8989"), apiKey: env("SONARR_API_KEY") }),
  radarr: () => ({ url: env("RADARR_URL", "http://radarr:7878"), apiKey: env("RADARR_API_KEY") }),
  lidarr: () => ({ url: env("LIDARR_URL", "http://lidarr:8686"), apiKey: env("LIDARR_API_KEY") }),
  prowlarr: () => ({ url: env("PROWLARR_URL", "http://prowlarr:9696"), apiKey: env("PROWLARR_API_KEY") }),
  bazarr: () => ({ url: env("BAZARR_URL", "http://bazarr:6767"), apiKey: env("BAZARR_API_KEY") }),
  qbit: () => ({ url: env("QBIT_URL", "http://qbittorrent:8080"), user: env("QBIT_USER", "obelisk"), password: env("QBIT_PASSWORD") }),
  slskd: () => ({ url: env("SLSKD_URL", "http://slskd:5030"), apiKey: env("SLSKD_API_KEY") }),
  gluetun: () => ({ url: env("GLUETUN_URL", "http://gluetun:8000"), apiKey: env("GLUETUN_API_KEY") }),
  arm: () => ({ url: env("ARM_URL", "http://arm:8080"), user: "admin", password: env("ARM_UI_PASSWORD") }),
  worker: () => ({ url: env("WORKER_URL", "http://obelisk-worker:8090"), token: env("OBELISK_INTERNAL_TOKEN") }),
  hostdSocket: () => env("HOSTD_SOCKET", "/run/obelisk/hostd.sock"),
  protonvpnConfigured: () => !!opt("PROTONVPN_WIREGUARD_PRIVATE_KEY"),
};
