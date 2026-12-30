import { createClient } from "jsr:@supabase/supabase-js@2";
// Same pure-JS codecs as kyc-upload: only the parts used, to fit the cold-start limits.
import { Buffer } from "node:buffer";
import { createJimp } from "npm:@jimp/core@1.6.0";
import jpeg from "npm:@jimp/js-jpeg@1.6.0";
import png from "npm:@jimp/js-png@1.6.0";
import { methods as resize } from "npm:@jimp/plugin-resize@1.6.0";

import { handleRidePermitUpload, type PermitDeps } from "./permit.ts";

const Jimp = createJimp({ formats: [jpeg, png], plugins: [resize] });

/**
 * Ride permit upload (F4.1). The rider's app posts multipart `ride_type`, `kind`, `expires_on` (optional) and
 * `file` with their JWT (`verify_jwt = true`); all logic lives in `permit.ts` (tested with `pnpm test:functions`).
 * SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleRidePermitUpload(request, {
    env: {
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      anonKey: Deno.env.get("SUPABASE_ANON_KEY"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    },
    createClient: createClient as unknown as PermitDeps["createClient"],
    decode: (input) => Jimp.fromBuffer(Buffer.from(input)),
    uuid: () => crypto.randomUUID(),
    log: (message) => console.log(message),
  })
);
