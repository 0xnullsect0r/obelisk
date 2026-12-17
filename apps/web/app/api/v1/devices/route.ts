import { json, route } from "@/lib/api";
import { listDevices } from "@/lib/devices";

export const GET = route({ auth: "any" }, ({ who }) =>
  json({
    items: listDevices().map((d) => ({
      id: d.id, name: d.name, platform: d.platform, createdAt: d.created_at, lastSeenAt: d.last_seen_at, parentId: d.parent_id,
      current: who?.kind === "device" && who.device.id === d.id,
    })),
  }),
);
