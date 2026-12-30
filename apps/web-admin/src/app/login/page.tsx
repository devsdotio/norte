import { Bike, FileCheck2, MapPinned, ShoppingBag } from "lucide-react";
import { safeNextPath } from "@/lib/safe-redirect";
import { NorteArt } from "@/components/ui/norte-art";
import { Notice } from "@/components/ui/notice";
import { Wordmark } from "@/components/ui/wordmark";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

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

          <h1 className="text-display text-ink">
            Sign in
          </h1>
          <p className="mt-2 text-sm text-ink-muted">Use your Norte admin account.</p>

          {forbidden ? (
            <Notice tone="warning" title="No admin access" className="mt-6">
              This account isn&apos;t an admin. Ask an existing admin to grant access, then sign in
              again.
            </Notice>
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
  { icon: FileCheck2, label: "Review riders and their documents" },
  { icon: ShoppingBag, label: "Follow errands and settle cancelled ones" },
  { icon: Bike, label: "Check rider cash, credit and top-ups" },
  { icon: MapPinned, label: "Set delivery fares for Bogo" },
] as const;

function BrandPanel() {
  return (
    <aside className="hidden w-[46%] max-w-2xl flex-col justify-between bg-info p-12 text-white lg:flex">
      <Wordmark variant="onBlue" className="text-white" />
      <div>
        <NorteArt name="delivery" className="mb-8 w-56 [@media(max-height:799px)]:hidden" />
        <p className="text-5xl font-extrabold leading-[1.04] tracking-tight xl:text-6xl">
          Every errand,
          <br />
          one local app.
        </p>
        <ul className="mt-10 grid gap-4">
          {FEATURES.map(({ icon: Icon, label }) => (
            <li key={label} className="flex items-center gap-3 text-base font-medium">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Icon aria-hidden className="h-5 w-5" />
              </span>
              {label}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm">Bogo City, Cebu</p>
    </aside>
  );
}
