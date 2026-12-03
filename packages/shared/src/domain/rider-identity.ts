import { PHASE1_BOGO } from "../config/pilot-bogo";
import { KycStatus } from "./enums";
import { DRIVERS_LICENSE_NUMBER_LENGTH, normalizeKycMatchKey } from "./kyc";

/**
 * F1.8 — one person, one rider account (ADR-022).
 *
 * The database is authoritative: `rider_submit_kyc()` claims the government ID
 * number, license number and plate in `rider_unique_claims`, so a second account
 * cannot submit with the same value. The helpers here only drive the form.
 */
export const GovernmentIdType = {
  PhilSys: "philsys",
  DriversLicense: "drivers_license",
  Passport: "passport",
  Umid: "umid",
  Voters: "voters",
  Postal: "postal",
  Prc: "prc",
} as const;

export type GovernmentIdType = (typeof GovernmentIdType)[keyof typeof GovernmentIdType];

export const governmentIdTypeLabels: Record<GovernmentIdType, string> = {
  [GovernmentIdType.PhilSys]: "PhilSys / National ID",
  [GovernmentIdType.DriversLicense]: "Driver's license",
  [GovernmentIdType.Passport]: "Passport",
  [GovernmentIdType.Umid]: "UMID",
  [GovernmentIdType.Voters]: "Voter's ID",
  [GovernmentIdType.Postal]: "Postal ID",
  [GovernmentIdType.Prc]: "PRC ID",
};

/**
 * What the "ID number" is for each card, so the rider types the right one.
 * The number must match the card in the government ID photo; it is what makes
 * a second account by the same person impossible (ADR-022).
 */
export const governmentIdNumberHints: Record<
  GovernmentIdType,
  { label: string; example: string; where: string }
> = {
  [GovernmentIdType.PhilSys]: {
    label: "PhilSys Card Number (PCN)",
    example: "1234-5678-9012-3456",
    where: "16 digits on the front of the card, or the PCN on your ePhilID",
  },
  [GovernmentIdType.DriversLicense]: {
    label: "License number",
    example: "N01-23-456789",
    where: "Top of the card, next to your name",
  },
  [GovernmentIdType.Passport]: {
    label: "Passport number",
    example: "P1234567A",
    where: "Upper right of the photo page",
  },
  [GovernmentIdType.Umid]: {
    label: "Common Reference Number (CRN)",
    example: "0111-1234567-8",
    where: "12 digits on the front, labelled CRN",
  },
  [GovernmentIdType.Voters]: {
    label: "Voter's ID number (VIN)",
    example: "1234-5678A-B123CDE45678-9",
    where: "Below your photo",
  },
  [GovernmentIdType.Postal]: {
    label: "Postal Reference Number (PRN)",
    example: "ABCD1234567890",
    where: "Front of the card, labelled PRN",
  },
  [GovernmentIdType.Prc]: {
    label: "PRC registration number",
    example: "0123456",
    where: "7 digits on the front, labelled Registration No.",
  },
};

/**
 * How each card prints its number, so the field formats as the rider types.
 * `groups` are the character counts between dashes; `length` is checked only
 * where every card of that type has the same count (voter's and postal IDs
 * vary between card generations, so they are formatted but not counted).
 * The server compares numbers by `kyc_match_key`, which ignores the dashes.
 */
export const governmentIdNumberFormats: Record<
  GovernmentIdType,
  { groups: readonly number[]; digitsOnly: boolean; length: number | null }
> = {
  [GovernmentIdType.PhilSys]: { groups: [4, 4, 4, 4], digitsOnly: true, length: 16 },
  [GovernmentIdType.DriversLicense]: {
    groups: [3, 2, 6],
    digitsOnly: false,
    length: DRIVERS_LICENSE_NUMBER_LENGTH,
  },
  [GovernmentIdType.Passport]: { groups: [9], digitsOnly: false, length: 9 },
  [GovernmentIdType.Umid]: { groups: [4, 7, 1], digitsOnly: true, length: 12 },
  [GovernmentIdType.Voters]: { groups: [4, 5, 12, 1], digitsOnly: false, length: null },
  [GovernmentIdType.Postal]: { groups: [16], digitsOnly: false, length: null },
  [GovernmentIdType.Prc]: { groups: [7], digitsOnly: true, length: 7 },
};

/** Characters the formatted number can hold, dashes included. */
export function governmentIdNumberMaxChars(type: GovernmentIdType): number {
  const { groups } = governmentIdNumberFormats[type];
  return groups.reduce((sum, n) => sum + n, 0) + groups.length - 1;
}

/**
 * Formats a typed or pasted ID number the way the card prints it: keeps only
 * letters and digits (digits for numeric cards), upper-cases, drops anything
 * past the card's length and puts the dashes back in.
 */
export function formatGovernmentIdNumber(type: GovernmentIdType, raw: string): string {
  const { groups, digitsOnly } = governmentIdNumberFormats[type];
  const kept = raw.toUpperCase().replace(digitsOnly ? /[^0-9]/g : /[^0-9A-Z]/g, "");
  const parts: string[] = [];
  let at = 0;
  for (const size of groups) {
    if (at >= kept.length) break;
    parts.push(kept.slice(at, at + size));
    at += size;
  }
  return parts.join("-");
}

export function isGovernmentIdType(value: string): value is GovernmentIdType {
  return (Object.values(GovernmentIdType) as string[]).includes(value);
}

export type RiderIdentityInput = {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  /** `YYYY-MM-DD` */
  birthdate: string;
  governmentIdType: GovernmentIdType | null;
  governmentIdNumber: string;
};

export type RiderIdentityField =
  | "firstName"
  | "middleName"
  | "lastName"
  | "birthdate"
  | "governmentIdType"
  | "governmentIdNumber";

export type RiderIdentityErrors = Partial<Record<RiderIdentityField, string>>;

/** Parses a strict calendar date; rejects rollovers such as 2000-02-31. */
function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/** Completed years on `today`; null when the birthdate is not a real date. */
export function ageInYears(birthdate: string, today = new Date()): number | null {
  const born = parseIsoDate(birthdate);
  if (!born) return null;
  const month = today.getUTCMonth() + 1;
  const hadBirthday =
    month > born.month || (month === born.month && today.getUTCDate() >= born.day);
  return today.getUTCFullYear() - born.year - (hadBirthday ? 0 : 1);
}

/** Matches the `rider_identities` column checks. */
export const RIDER_NAME_MAX_CHARS = 80;
export const GOVERNMENT_ID_NUMBER_MAX_CHARS = 60;

/**
 * Digits and symbols never appear in a name on a Philippine ID. Written as a
 * deny list so accented letters and ñ pass on every JS engine; mirrors
 * `rider_name_is_valid` in SQL.
 */
const NAME_FORBIDDEN = /[0-9!@#$%^&*()_+=<>?/\\|{}[\]~`;:",]/;

function nameError(value: string, which: "first" | "middle" | "last"): string | undefined {
  const trimmed = value.trim();
  if (which !== "middle" && trimmed.length < 2) {
    return `Enter your ${which} name as printed on your ID.`;
  }
  if (trimmed.length > RIDER_NAME_MAX_CHARS) {
    return `Keep this to ${RIDER_NAME_MAX_CHARS} characters or fewer.`;
  }
  if (NAME_FORBIDDEN.test(trimmed)) {
    return "Use letters only — no numbers or symbols.";
  }
  return undefined;
}

export function validateRiderIdentity(
  input: RiderIdentityInput,
  today = new Date(),
): RiderIdentityErrors {
  const errors: RiderIdentityErrors = {};

  const first = nameError(input.firstName, "first");
  if (first) errors.firstName = first;
  const middle = nameError(input.middleName ?? "", "middle");
  if (middle) errors.middleName = middle;
  const last = nameError(input.lastName, "last");
  if (last) errors.lastName = last;

  const age = ageInYears(input.birthdate, today);
  if (input.birthdate.trim().length === 0) {
    errors.birthdate = "Choose your birthdate as printed on your ID.";
  } else if (age === null) {
    errors.birthdate = "Use the format YYYY-MM-DD.";
  } else if (age < PHASE1_BOGO.riderMinAgeYears) {
    errors.birthdate = `Riders must be at least ${PHASE1_BOGO.riderMinAgeYears} years old.`;
  } else if (age > 100) {
    errors.birthdate = "Check the birth year.";
  }

  if (!input.governmentIdType) {
    errors.governmentIdType = "Choose the ID you will photograph.";
  }
  if (input.governmentIdNumber.trim().length > GOVERNMENT_ID_NUMBER_MAX_CHARS) {
    errors.governmentIdNumber = `Keep this to ${GOVERNMENT_ID_NUMBER_MAX_CHARS} characters or fewer.`;
  } else if (normalizeKycMatchKey(input.governmentIdNumber) === null) {
    errors.governmentIdNumber = "Enter the full ID number using letters, numbers, spaces or dashes.";
  } else if (input.governmentIdType) {
    const { length, digitsOnly } = governmentIdNumberFormats[input.governmentIdType];
    const typed = input.governmentIdNumber.replace(/[^0-9A-Za-z]/g, "").length;
    if (length !== null && typed !== length) {
      errors.governmentIdNumber = `${governmentIdNumberHints[input.governmentIdType].label} has ${length} ${digitsOnly ? "digits" : "characters"} — check it against your ID.`;
    }
  }

  return errors;
}

/**
 * While ops is looking at an application, and after approval, the rider's
 * identity, vehicle and documents are read-only. Mirrors `rider_kyc_is_editable`.
 */
export function canEditKyc(status: KycStatus): boolean {
  return (
    status === KycStatus.Draft ||
    status === KycStatus.Resubmit ||
    status === KycStatus.Rejected
  );
}

/** Going online, declaring cash and accepting errands need approval. */
export function canWorkAsRider(status: KycStatus): boolean {
  return status === KycStatus.Approved;
}
