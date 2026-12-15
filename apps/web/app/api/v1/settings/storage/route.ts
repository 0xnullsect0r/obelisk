import { jf, worker } from "@obelisk/backends";
import { json, route } from "@/lib/api";

/** Pool / scratch space, SnapRAID, SMART (worker) and the Jellyfin libraries (names + paths). */
export const GET = route({ auth: "any" }, async () => {
  const [status, smart, libs] = await Promise.all([
    worker<{ disks?: unknown; snapraid?: unknown }>("GET", "/status").catch(() => null),
    worker("GET", "/smart").catch(() => null),
    jf<{ Name: string; CollectionType?: string; Locations?: string[] }[]>("GET", "/Library/VirtualFolders", {}, "admin").catch(() => null),
  ]);
  return json({
    disks: status?.disks ?? null,
    snapraid: status?.snapraid ?? null,
    smart,
    libraries: libs?.map((l) => ({ name: l.Name, type: l.CollectionType ?? null, paths: l.Locations ?? [] })) ?? null,
  });
});
