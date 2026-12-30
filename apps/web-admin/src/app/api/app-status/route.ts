import { get } from "@vercel/global-config";
import { NextResponse } from "next/server";

import { readAppStatus } from "@/lib/admin/app-status";

/**
 * GET /api/app-status — the app's minimum version and outage notice, from the Vercel Global Config item
 * `appStatus` (edited in the Vercel dashboard, no deploy). Public and Supabase-free on purpose (see
 * `lib/admin/app-status.ts`); left out of `middleware.ts`. The CDN header keeps Global Config reads low.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const configured = Boolean(process.env.GLOBAL_CONFIG || process.env.EDGE_CONFIG);
  const { status, ok } = await readAppStatus(() =>
    configured ? get("appStatus") : Promise.reject(new Error("Global Config is not connected")),
  );
  return NextResponse.json(status, {
    headers: {
      "Cache-Control": ok
        ? "public, s-maxage=30, stale-while-revalidate=300"
        : "public, s-maxage=5, stale-while-revalidate=30",
    },
  });
}
