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

/** React Native sets __DEV__; under Node (Vitest) fall back to NODE_ENV. */
const IS_DEV =
  typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";

const RATE_LIMITED = /rate limit|too many|over_sms_send_rate_limit|security purposes/i;
const RATE_LIMITED_TEXT = "Too many codes requested. Wait a minute, then try again.";

/** Maps Supabase Auth send-code errors to plain text (F1.1). Setup hints show in dev builds only. */
export function friendlyPhoneAuthError(message: string): string {
  if (RATE_LIMITED.test(message)) return RATE_LIMITED_TEXT;
  if (!IS_DEV) return "We couldn't send a code right now. Try again in a few minutes.";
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
/** Maps Supabase Auth verify-code errors to plain text (F1.1). */
export function friendlyOtpVerifyError(message: string): string {
  if (RATE_LIMITED.test(message)) return RATE_LIMITED_TEXT;
  if (/expired|invalid|otp/i.test(message)) {
    return "That code is wrong or has expired. Check the SMS, or send a new code.";
  }
  return "We couldn't check the code. Check your connection and try again.";
}
