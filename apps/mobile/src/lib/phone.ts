/** Normalize Philippine mobile input to E.164 (+63…) for Supabase Auth SMS OTP. */
export function toE164Philippines(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 0) return null;

  if (digits.startsWith("63") && digits.length === 12) {
    return `+${digits}`;
  }
  if (digits.startsWith("0") && digits.length === 11) {
    return `+63${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith("9")) {
    return `+63${digits}`;
  }
  if (input.startsWith("+63") && digits.length === 12) {
    return `+${digits}`;
  }
  return null;
}

/** Maps Supabase Auth errors to pilot-friendly text (F1.1). */
export function friendlyPhoneAuthError(message: string): string {
  if (/unsupported phone provider|phone_provider_disabled/i.test(message)) {
    return [
      "Phone sign-in is not enabled on your Supabase project.",
      "Dashboard: Authentication → Sign in / Providers → Phone → Enable.",
      "For dev without SMS: add Test phone numbers + fixed OTP in the same screen.",
      "For real SMS: configure Twilio (or use a Send SMS hook e.g. Semaphore).",
    ].join(" ");
  }
  return message;
}

export function maskPhoneE164(e164: string): string {
  if (e164.length < 8) return e164;
  return `${e164.slice(0, 4)} ••• ••${e164.slice(-2)}`;
}