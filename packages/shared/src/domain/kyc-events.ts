import { kycDocumentKindLabels, type KycDocumentKind } from "./kyc";

/**
 * Rider remark history (F1.8 / ADR-022): one row per ops decision in
 * `rider_kyc_events`. Values mirror the table's check constraint.
 */
export const KycEventType = {
  Submitted: "submitted",
  DocumentApproved: "document_approved",
  DocumentRejected: "document_rejected",
  Approved: "approved",
  Rejected: "rejected",
  Reopened: "reopened",
  Suspended: "suspended",
  Reinstated: "reinstated",
  ClaimsReleased: "claims_released",
  /** Ops returned a pending application for changes (F1.10). */
  SentBack: "sent_back",
  /** KYC files and typed details removed 12 months after deactivation (F1.16 / ADR-055). */
  KycPurged: "kyc_purged",
} as const;

export type KycEventType = (typeof KycEventType)[keyof typeof KycEventType];

export function isKycEventType(value: string): value is KycEventType {
  return (Object.values(KycEventType) as string[]).includes(value);
}

/** Whether the event is bad news for the rider (shown as a warning). */
export function isAdverseKycEvent(event: KycEventType): boolean {
  return (
    event === KycEventType.DocumentRejected ||
    event === KycEventType.Rejected ||
    event === KycEventType.SentBack ||
    event === KycEventType.Suspended
  );
}

/** Plain-language title for one history row, as the rider or ops sees it. */
export function kycEventTitle(event: KycEventType, documentKind?: string | null): string {
  const doc =
    documentKind && documentKind in kycDocumentKindLabels
      ? kycDocumentKindLabels[documentKind as KycDocumentKind]
      : "A document";
  switch (event) {
    case KycEventType.Submitted:
      return "Application submitted";
    case KycEventType.DocumentApproved:
      return `${doc} approved`;
    case KycEventType.DocumentRejected:
      return `${doc} needs a fix`;
    case KycEventType.Approved:
      return "Approved to ride";
    case KycEventType.Rejected:
      return "Application rejected";
    case KycEventType.Reopened:
      return "Application reopened for review";
    case KycEventType.Suspended:
      return "Account suspended";
    case KycEventType.Reinstated:
      return "Account reinstated";
    case KycEventType.ClaimsReleased:
      return "ID numbers released";
    case KycEventType.SentBack:
      return "Sent back for changes";
    case KycEventType.KycPurged:
      return "KYC removed after 12 months";
  }
}
