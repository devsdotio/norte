import { LoginForm } from "./login-form";

type LoginPageProps = {
  searchParams: Promise<{ error?: string; next?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = params.next?.startsWith("/") ? params.next : "/";
  const forbidden = params.error === "forbidden";

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface p-6">
      <div className="w-full max-w-md rounded-3xl border border-surface-muted bg-white p-8 shadow-card">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Norte admin</p>
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em] text-brand-ink">Sign in</h1>
        <p className="mt-2 text-sm text-slate-600">
          Bogo pilot ops. Admin accounts use email + password and{" "}
          <code className="text-xs">profiles.role = admin</code>.
        </p>
        {forbidden ? (
          <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
            Signed in, but this account is not an admin.
          </p>
        ) : null}
        <LoginForm nextPath={nextPath} />
      </div>
    </div>
  );
}