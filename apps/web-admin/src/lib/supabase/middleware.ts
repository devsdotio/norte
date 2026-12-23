import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { UserRole } from "@norte/shared";
import { type NextRequest, NextResponse } from "next/server";

import { isPayReturnPath } from "@/lib/pay-return";
import { safeNextPath } from "@/lib/safe-redirect";

/**
 * Pages for signed-out admins (`/login` and its sub-paths); a signed-in admin is sent on from them.
 * `/pay/return` (F6.3) is public too, but as an exact path that skips the session altogether (`isPayReturnPath`):
 * riders land there from Xendit, and it must neither redirect a signed-in admin nor read or refresh any cookie.
 */
const PUBLIC_PATHS = ["/login"];

// Plain page: the app shell needs Supabase too, so this can't be a React route.
const UNREACHABLE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Can't connect · Norte Admin</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 system-ui,sans-serif;background:#f6f5fb;color:#1c1b29}
main{max-width:26rem;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 1px 3px rgb(0 0 0/.08)}h1{font-size:1.15rem;margin:0 0 .5rem}p{margin:0 0 1rem;color:#5d5b72}
button{font:inherit;font-weight:600;padding:.55rem 1.1rem;border:0;border-radius:999px;background:#2f6bff;color:#fff;cursor:pointer}</style></head>
<body><main><h1>We can't connect right now</h1><p>You're still signed in. Check your internet connection, then try again.</p>
<button onclick="location.reload()">Try again</button></main></body></html>`;

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function updateSession(request: NextRequest) {
  if (isPayReturnPath(request.nextUrl.pathname)) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return supabaseResponse;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isLogin = isPublicPath(pathname);
  const isApi = pathname.startsWith("/api/");

  // Supabase unreachable (DNS or connect failure) is not "signed out": keep the
  // session and say so, instead of bouncing a signed-in admin to /login.
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (!user && hasSession && isAuthRetryableFetchError(authError)) {
    if (isApi) {
      return NextResponse.json({ error: "We can't connect right now. Please try again." }, { status: 503 });
    }
    return new NextResponse(UNREACHABLE_HTML, {
      status: 503,
      headers: { "content-type": "text/html; charset=utf-8", "retry-after": "5" },
    });
  }

  if (!user && !isLogin) {
    if (isApi) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    if (pathname !== "/") {
      redirectUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(redirectUrl);
  }

  if (user && !isLogin) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.role !== UserRole.Admin) {
      if (isApi) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/login";
      redirectUrl.searchParams.set("error", "forbidden");
      return NextResponse.redirect(redirectUrl);
    }
  }

  if (user && isLogin) {
    // Same check as the login action (lib/safe-redirect.ts); the target is always on this site.
    const redirectUrl = new URL(safeNextPath(request.nextUrl.searchParams.get("next")), request.nextUrl.origin);
    return NextResponse.redirect(redirectUrl);
  }

  return supabaseResponse;
}