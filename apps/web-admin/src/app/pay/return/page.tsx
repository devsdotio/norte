import type { Metadata } from "next";

import { appReturnUrl, toSearchParams } from "@/lib/pay-return";

/*
 * F6.3 — where PayMongo sends a rider after GCash checkout. Public (no session, exact path in the middleware), reads no
 * data and sets no cookies: it only sends the rider back into the Norte app. Whether the payment went through is
 * decided by Norte with PayMongo, never by this page.
 */
export const metadata: Metadata = {
  title: { absolute: "Back to Norte" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PayReturnPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const target = appReturnUrl(toSearchParams(await searchParams));

  return (
    <main className="grid min-h-screen place-items-center bg-surface-muted p-6">
      <meta httpEquiv="refresh" content={`0;url=${target}`} />
      <div className="w-full max-w-sm rounded-3xl bg-surface-card p-6 text-center shadow-rim">
        <h1 className="text-section text-ink">Back to Norte</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Your credit shows in the app once Norte confirms the payment. If the app doesn&apos;t open, tap the button.
        </p>
        <a
          href={target}
          className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-bold text-primary-fg"
        >
          Open Norte
        </a>
      </div>
    </main>
  );
}
