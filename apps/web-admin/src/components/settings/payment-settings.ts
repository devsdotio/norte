/** `payment_settings_online_expiry_range` and `admin_set_payment_settings` (20260104090000). */
export const ONLINE_EXPIRY_MIN_MINUTES = 10;
export const ONLINE_EXPIRY_MAX_MINUTES = 1440;

/** Whole minutes typed by ops; NaN when it isn't a whole number. */
export function minutesInput(input: string): number {
  const cleaned = input.replace(/[,\s]/g, "");
  return /^\d+$/.test(cleaned) ? Number.parseInt(cleaned, 10) : Number.NaN;
}

/** What is wrong with the form, or null. The server checks the same things. */
export function paymentSettingsProblem(input: {
  gcashAccountName: string;
  gcashNumber: string;
  minOnlineCreditCentavos: number;
  topupMinCentavos: number;
  topupMaxCentavos: number;
  /** F6.3: how long a PayMongo checkout stays open; checked when given (the form always gives it). */
  onlinePaymentExpiryMinutes?: number;
}): string | null {
  const name = input.gcashAccountName.trim();
  const number = input.gcashNumber.replace(/[\s-]/g, "");
  if ((name === "") !== (number === "")) return "Enter both the GCash account name and number, or neither.";
  if (name !== "" && (name.length < 2 || name.length > 80)) return "Enter the GCash account name as it shows in GCash.";
  if (number !== "" && !/^09\d{9}$/.test(number)) return "Enter the GCash number as 11 digits starting with 09.";
  const amounts = [input.minOnlineCreditCentavos, input.topupMinCentavos, input.topupMaxCentavos];
  if (amounts.some((value) => !Number.isFinite(value) || value < 0)) return "Enter each amount in pesos, e.g. 200.";
  if (input.topupMinCentavos <= 0 || input.topupMaxCentavos < input.topupMinCentavos) {
    return "The smallest top-up must be above zero and not more than the largest.";
  }
  if (input.onlinePaymentExpiryMinutes !== undefined) {
    const minutes = input.onlinePaymentExpiryMinutes;
    if (!Number.isInteger(minutes) || minutes < ONLINE_EXPIRY_MIN_MINUTES || minutes > ONLINE_EXPIRY_MAX_MINUTES) {
      return "Set the payment expiry between 10 and 1,440 minutes.";
    }
  }
  return null;
}
