import { HttpError, json, nocache, route } from "@/lib/api";
import { createWatchDevice, WatchSetupError } from "@/lib/devices";

/**
 * Device token only (the phone app's Settings → Set up watch): a device token for the calling
 * phone's watch, handed to the watch over the Wear Data Layer. Device tokens still can't create
 * pairing codes; this mints exactly one child device ("<phone> watch"), replacing the phone's
 * previous watch. A watch's own token gets 403 here. The owner's session gets 403 too: the web
 * pairs devices with codes.
 */
export const POST = route({ auth: "any", limit: ["watch", 10, 600] }, ({ who }) => {
  if (who?.kind !== "device") throw new HttpError(403, "only a paired phone can set up its watch");
  try {
    return json(createWatchDevice(who.device), { status: 201, headers: nocache });
  } catch (e) {
    if (e instanceof WatchSetupError) throw new HttpError(403, e.message);
    throw e;
  }
});
