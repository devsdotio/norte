// Before each Maestro flow (maestro-android.sh): an online device rider's location counts as just sent.
// The seed puts the rider online before the emulator boots, and riders are offered only with a location from the
// last 10 minutes (rider_location_is_fresh, 20251217090000). The app sends its own while a rider is signed in on the
// device; this covers the seeded presence the customer flows pick. Local stack only (stack() refuses anything else).
import { readFileSync } from "node:fs";

import { stack } from "./lib.mjs";

const seed = JSON.parse(readFileSync(new URL("./.seed.json", import.meta.url), "utf8"));
const phone = String(seed.riderPhone ?? "");
if (!/^63\d{10}$/.test(phone)) throw new Error("No device rider phone in .seed.json");
const n = stack().psql(`with u as (
  update public.rider_presence as pr set last_location_at = now(), updated_at = now()
  from auth.users as au
  where au.id = pr.rider_id and au.phone = '${phone}' and pr.online and pr.last_location is not null
  returning 1)
select count(*) from u`);
console.log(`device rider location refreshed: ${n}`);
