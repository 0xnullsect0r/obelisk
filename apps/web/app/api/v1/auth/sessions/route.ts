import { json, route } from "@/lib/api";
import { listSessions } from "@/lib/session";

export const GET = route({ auth: "owner" }, ({ who }) =>
  json({
    items: listSessions().map((s) => ({
      id: s.id_hash,
      createdAt: s.created_at,
      lastSeenAt: s.last_seen_at,
      expiresAt: s.expires_at,
      userAgent: s.user_agent,
      ip: s.ip,
      current: who?.kind === "owner" && who.sessionHash === s.id_hash,
    })),
  }),
);
