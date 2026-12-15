import { worker } from "@obelisk/backends";
import { HttpError, json, route } from "@/lib/api";

export const GET = route<{ drive: string }>({ auth: "any" }, async ({ req, params }) => {
  if (!/^[\w-]{1,32}$/.test(params.drive)) throw new HttpError(400, "bad drive");
  const lines = Math.min(1000, Math.max(10, Number(req.nextUrl.searchParams.get("lines")) || 200));
  return json(await worker("GET", `/discs/${params.drive}/log`, { query: { lines } }));
});
