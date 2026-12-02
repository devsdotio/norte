import { Bike, FileCheck2, MapPinned, ShieldAlert, ShoppingBag } from "lucide-react";
import { safeNextPath } from "@/lib/safe-redirect";
import { LoginForm } from "./login-form";

type LoginPageProps = {
  searchParams: Promise<{ error?: string; next?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);
  const forbidden = params.error === "forbidden";

  return (
    <main className="flex min-h-screen overflow-x-hidden bg-surface">
      <BrandPanel />

      <section className="flex min-w-0 flex-1 items-center justify-center bg-surface-card px-6 py-12">
        <div className="animate-rise-in w-full max-w-sm">
          <Wordmark className="mb-12 text-brand-graphite lg:hidden" />

          <h1 className="font-display text-3xl font-extrabold tracking-tight text-brand-graphite">
            Sign in
          </h1>
          <p className="mt-2 text-sm text-slate-500">Use your Norte admin account.</p>

          {forbidden ? (
            <div
              className="mt-6 flex gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900"
              role="alert"
            >
              <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                This account isn&apos;t an admin. Ask an existing admin to grant access, then sign
                in again.
              </p>
            </div>
          ) : null}

          <div className="mt-8">
            <LoginForm nextPath={nextPath} />
          </div>
        </div>
      </section>
    </main>
  );
}

const FEATURES = [
  { icon: FileCheck2, label: "KYC review" },
  { icon: ShoppingBag, label: "Errands" },
  { icon: Bike, label: "Riders" },
  { icon: MapPinned, label: "Zones" },
] as const;

function BrandPanel() {
  return (
    <aside className="relative hidden w-[46%] max-w-2xl flex-col justify-between overflow-hidden bg-brand-graphite p-12 text-white lg:flex">
      {/* Depth: blue glow, coral ember, faint grid */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-brand-blue/45 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-32 right-[-6rem] h-80 w-80 rounded-full bg-brand-coral/25 blur-[100px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgb(var(--color-lavender-mist))_1px,transparent_1px),linear-gradient(90deg,rgb(var(--color-lavender-mist))_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]"
      />
      <Rings />

      <Wordmark className="relative text-white" />

      <div className="relative">
        <StatusCard />

        <span className="mt-10 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-brand-lavender backdrop-blur">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-brand-coral" />
          Pabili · Padeliver
        </span>
        <p className="mt-5 font-display text-5xl font-extrabold italic leading-[1.04] tracking-tight xl:text-6xl">
          Every errand,
          <br />
          <span className="text-brand-coral">one local app.</span>
        </p>
        <p className="mt-5 max-w-sm text-sm leading-relaxed text-brand-lavender/75">
          The ops console for the Bogo pilot: review riders, follow errands and tune zones in one
          place.
        </p>

        <ul className="mt-8 flex flex-wrap gap-2">
          {FEATURES.map(({ icon: Icon, label }) => (
            <li
              key={label}
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-brand-lavender/90"
            >
              <Icon aria-hidden className="h-3.5 w-3.5 text-brand-coral" />
              {label}
            </li>
          ))}
        </ul>
      </div>

      <p className="relative text-xs text-brand-lavender/50">Bogo City, Cebu</p>
    </aside>
  );
}

/** Decorative live-status card, echoing the mobile auth hero. */
function StatusCard() {
  return (
    <div
      aria-hidden
      className="animate-float-slow w-72 -rotate-2 rounded-3xl border border-white/10 bg-white/[0.06] p-5 shadow-2xl shadow-black/30 backdrop-blur-md"
    >
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-coral">
          <span className="h-3 w-3 rounded-full bg-brand-graphite" />
        </span>
        <div>
          <p className="text-sm font-semibold">Rider on the way</p>
          <p className="text-xs text-brand-lavender/70">Pabili · 12 min</p>
        </div>
      </div>
      <div className="relative mt-5 h-1.5 rounded-full bg-white/15">
        <div className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-brand-coral" />
        <span className="absolute left-0 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white" />
        <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-4 ring-brand-coral/30" />
        <span className="absolute right-0 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white/30" />
      </div>
      <div className="mt-3 flex justify-between text-[11px] text-brand-lavender/60">
        <span>Confirmed</span>
        <span className="font-semibold text-white">Purchasing</span>
        <span>Delivered</span>
      </div>
    </div>
  );
}

function Wordmark({ className }: { className?: string }) {
  return (
    <p className={`flex items-end font-display text-2xl font-extrabold tracking-tight ${className ?? ""}`}>
      norte
      <span aria-hidden className="mb-1.5 ml-1 h-2 w-2 rounded-full bg-brand-coral" />
    </p>
  );
}

function Rings() {
  return (
    <div aria-hidden className="pointer-events-none absolute -right-48 -top-48 h-[30rem] w-[30rem]">
      <div className="absolute inset-0 rounded-full border border-brand-lavender/10" />
      <div className="absolute inset-16 rounded-full border border-brand-lavender/10" />
      <div className="absolute inset-32 rounded-full border border-brand-lavender/15" />
    </div>
  );
}
