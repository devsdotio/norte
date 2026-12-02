import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6">
      <p className="font-display text-2xl font-bold text-brand-graphite">Page not found</p>
      <Link href="/" className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-semibold text-white">
        Back to dashboard
      </Link>
    </div>
  );
}