/** What is wrong with the form, or null. The server checks the same things. */
export function paymentSettingsProblem(input: {
  gcashAccountName: string;
  gcashNumber: string;
  minOnlineCreditCentavos: number;
  topupMinCentavos: number;
  topupMaxCentavos: number;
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
  return null;
}
