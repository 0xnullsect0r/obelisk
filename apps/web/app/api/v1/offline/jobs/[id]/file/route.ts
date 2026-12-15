import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { HttpError, route } from "@/lib/api";

const DIR = () => process.env.OBELISK_OFFLINE_DIR ?? process.env.OFFLINE_DIR ?? "/scratch/offline";
const TYPES: Record<string, string> = { mp4: "video/mp4", mkv: "video/x-matroska", webm: "video/webm", m4a: "audio/mp4", mp3: "audio/mpeg", opus: "audio/ogg", ogg: "audio/ogg", flac: "audio/flac", aac: "audio/aac" };

/** A finished offline file (/scratch/offline/<jobId>.<ext>, read-only mount), with Range support. */
export const GET = route<{ id: string }>({ auth: "any" }, async ({ req, params }) => {
  if (!/^[\w-]{1,64}$/.test(params.id)) throw new HttpError(400, "bad id");
  const name = (await fs.promises.readdir(/* turbopackIgnore: true */ DIR()).catch(() => [] as string[])).find((f) => f.startsWith(`${params.id}.`) && /^[\w-]+\.[a-z0-9]{2,5}$/.test(f));
  if (!name) throw new HttpError(404, "not ready");
  const file = path.join(/* turbopackIgnore: true */ DIR(), name);
  const size = (await fs.promises.stat(file)).size;
  const ext = name.split(".").pop() ?? "";
  const h = new Headers({ "content-type": TYPES[ext] ?? "application/octet-stream", "accept-ranges": "bytes", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" });
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  let start = 0, end = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    status = 206;
    h.set("content-range", `bytes ${start}-${end}/${size}`);
  }
  h.set("content-length", String(end - start + 1));
  const stream = fs.createReadStream(file, { start, end });
  req.signal.addEventListener("abort", () => stream.destroy());
  return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers: h });
});
