"use client";

import { ArrowRight, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useActionState, useState } from "react";
import { type LoginState, signInWithEmail } from "./actions";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

type LoginFormProps = {
  nextPath: string;
};

const inputClass =
  "peer h-12 w-full rounded-2xl border border-transparent bg-surface-muted pl-11 pr-4 text-base text-ink shadow-well outline-none transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none focus:ring-4 focus:ring-info/15 focus-visible:outline-none aria-[invalid=true]:border-danger sm:text-sm";

const iconClass =
  "pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle transition duration-fast peer-focus:text-info";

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
        <label htmlFor="email" className="mb-2 block text-sm font-semibold text-ink">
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
            aria-invalid={state.error ? true : undefined}
            aria-describedby={state.error ? "login-error" : undefined}
            className={inputClass}
          />
          <Mail aria-hidden className={iconClass} />
        </div>
      </div>

      <div>
        <label htmlFor="password" className="mb-2 block text-sm font-semibold text-ink">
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
            aria-invalid={state.error ? true : undefined}
            aria-describedby={state.error ? "login-error" : undefined}
            className={`${inputClass} pr-12`}
          />
          <Lock aria-hidden className={iconClass} />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-ink-subtle transition duration-fast hover:bg-surface-card hover:text-ink"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {state.error ? (
        <Notice tone="danger">
          <span id="login-error">{state.error}</span>
        </Notice>
      ) : null}

      <Button
        type="submit"
        variant="accent"
        size="lg"
        loading={pending}
        loadingLabel="Signing in…"
        className="group w-full"
      >
        Sign in
        <ArrowRight aria-hidden className="transition-transform duration-fast group-hover:translate-x-0.5" />
      </Button>
    </form>
  );
}
