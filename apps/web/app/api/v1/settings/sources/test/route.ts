import { z } from "zod";
import { arr, BackendError } from "@obelisk/backends";
import { body, json, route } from "@/lib/api";
import { buildIndexer } from "@/lib/prowlarr";

/** Tests a definition + values without saving (Prowlarr POST /indexer/test). */
export const POST = route({ auth: "owner", limit: ["srctest", 30, 300] }, async ({ req }) => {
  const b = await body(req, z.object({ definition: z.string().min(1).max(120), name: z.string().max(120).optional(), fields: z.record(z.string(), z.unknown()).default({}) }));
  try {
    await arr("prowlarr", "POST", "indexer/test", { body: await buildIndexer(b.definition, b.name, b.fields), timeoutMs: 90000 });
    return json({ ok: true });
  } catch (e) {
    if (e instanceof BackendError && e.status === 400) {
      let errors: string[] = [];
      try {
        const raw = JSON.parse(e.message.replace(/^[^:]+: \d+ /, "")) as { errorMessage?: string }[];
        errors = raw.map((x) => x.errorMessage ?? "").filter(Boolean);
      } catch {
        errors = ["The indexer test failed."];
      }
      return json({ ok: false, errors });
    }
    throw e;
  }
});
