"use client";

import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { useActionState, useState } from "react";
import { type LoginState, signInWithEmail } from "./actions";

type LoginFormProps = {
  nextPath: string;
};

const inputClass =
  "peer h-12 w-full rounded-2xl border border-surface-muted bg-surface pl-11 pr-4 text-base text-brand-graphite outline-none transition placeholder:text-slate-400 focus:border-brand-blue focus:bg-white focus:ring-4 focus:ring-brand-blue/15 sm:text-sm";

const iconClass =
  "pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition peer-focus:text-brand-blue";

export function LoginForm({ nextPath }: LoginFormProps) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(
    signInWithEmail,
    {},
  );
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={formAction} className="space-y-5" aria-busy={pending}>
      <input type="hidden" name="next" value={nextPath} />

      <div>
        <label htmlFor="email" className="mb-2 block text-sm font-semibold text-brand-graphite">
          Email
        </label>
        <div className="relative">
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            autoFocus
            className={inputClass}
          />
          <Mail aria-hidden className={iconClass} />
        </div>
      </div>

      <div>
        <label htmlFor="password" className="mb-2 block text-sm font-semibold text-brand-graphite">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            required
            className={`${inputClass} pr-12`}
          />
          <Lock aria-hidden className={iconClass} />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-slate-400 transition hover:bg-surface-muted hover:text-brand-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {state.error ? (
        <div
          className="flex gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{state.error}</p>
        </div>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="group relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-brand-coral text-sm font-bold text-brand-graphite transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-coral/40 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {pending ? (
          <>
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            Signing in…
          </>
        ) : (
          <>
            Sign in
            <ArrowRight
              aria-hidden
              className="h-4 w-4 transition group-hover:translate-x-0.5 motion-reduce:transition-none"
            />
          </>
        )}
      </button>
    </form>
  );
}
