import { worker } from "@obelisk/backends";
import { HttpError, json, route } from "@/lib/api";

export const POST = route<{ drive: string; action: string }>({ auth: "any" }, async ({ params }) => {
  if (!/^[\w-]{1,32}$/.test(params.drive) || (params.action !== "import" && params.action !== "eject")) throw new HttpError(400, "bad action");
  return json((await worker("POST", `/discs/${params.drive}/${params.action}`)) ?? { ok: true });
});
