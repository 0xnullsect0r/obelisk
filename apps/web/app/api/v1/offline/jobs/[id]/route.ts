import { worker } from "@obelisk/backends";
import { HttpError, json, route } from "@/lib/api";

export const GET = route<{ id: string }>({ auth: "any" }, async ({ params }) => {
  if (!/^[\w-]{1,64}$/.test(params.id)) throw new HttpError(400, "bad id");
  const j = await worker<{ status: string; progress?: number; size?: number; file?: string }>("GET", `/offline/${params.id}`);
  return json({ status: j.status, progress: j.progress ?? null, sizeBytes: j.size ?? null, ready: j.status === "done" || j.status === "completed", file: j.file ? `/api/v1/offline/jobs/${params.id}/file` : null });
});
