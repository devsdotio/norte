import { VehicleTier } from "../domain/enums";
import {
  DEFAULT_FLOAT_RESERVE_MULTIPLIER,
  DEFAULT_TIER_CASH_CAP_PHP,
  PILOT_PLATFORM_COMMISSION_RATE,
} from "../domain/payments";

/**
 * Locked Phase 1 (Bogo) parameters — change only via PR + `docs/PHASE1_LOCKED.md`.
 */
export const PHASE1_BOGO = {
  zoneSlug: "bogo-city",
  /** Where maps open before a pin is set (Bogo City hall area). Inside the zone boundary. */
  mapCenter: { lng: 124.0057, lat: 11.0517 },
  /** Street-level zoom for placing a pin. */
  mapZoom: 15,
  /** Flat delivery fee within Bogo city proper (PHP) */
  deliveryFeeBasePhp: 55,
  /** Per-km add-on outside city proper core (0 = not used in pilot v1) */
  deliveryFeePerKmPhp: 0,
  /** Store and drop-off closer than this price as a 0 m trip (ADR-031). Mirrors public.pricing_meters(). */
  shortTripMeters: 150,
  /** Customers with this many wrong-pin reports from riders are flagged for ops review (ADR-031). */
  wrongPinFlagReports: 2,
  /** "I'm here" works only this close to the drop-off pin (ADR-051). Mirrored in `rider_arrive_dropoff`. */
  dropoffArrivalMeters: 200,
  /** "Can't get the code?" opens this long after "I'm here" (spec 2026-12-19 §4.6). Mirrored in `handoff_fallback_check`. */
  handoffFallbackWaitMinutes: 5,
  /** Wrong handoff codes before the code locks (ADR-050). Mirrored in `rider_check_handoff_code`. */
  handoffCodeMaxTries: 5,
  /** Photos of what to buy per Pabili (F2.1). Mirrored in `customer_attach_item_photos` and `errand_item_photos`. */
  itemPhotosMax: 3,
  /** New customers: max goods value (PHP) per errand until they have enough delivered errands (F1.2). */
  newCustomerGoodsCapPhp: 300,
  /** Delivered errands after which the new-customer goods cap lifts (F1.2). */
  newCustomerUntilDelivered: 2,
  floatReserveMultiplier: DEFAULT_FLOAT_RESERVE_MULTIPLIER,
  tierCashCapPhp: { ...DEFAULT_TIER_CASH_CAP_PHP },
  /** Platform commission on delivery fee only during pilot. Pinned to `commission_for_delivery_fee` in SQL (commission-rate.test.ts). */
  commissionRateOnDelivery: PILOT_PLATFORM_COMMISSION_RATE,
  /** Pasakay: commission on the discounted ride fare, in permille (120 = 12%). Ops set it per ride type, from 0 to the max. */
  rideCommissionPermilleDefault: 120,
  rideCommissionPermilleMax: 300,
  /** Pasakay: the senior / PWD / student discount, in permille (200 = 20%, RA 9994, RA 10754, RA 11314). */
  rideDiscountPermilleDefault: 200,
  /** Commission credit needed to go online (ADR-028). Default for `payment_settings`; ops can change it. */
  commissionWalletMinBalancePhp: 200,
  /** Smallest and largest single GCash top-up request (defaults for `payment_settings`). */
  creditTopupMinPhp: 100,
  creditTopupMaxPhp: 5000,
  /** Rider must confirm within this window after customer selects */
  riderConfirmTimeoutSeconds: 300,
  /** F2.8 Fastest rider (ADR-027): offers to the closest 5 eligible riders within 5 km, 45 s; widen once to 8 km. Mirrored in `fastest_make_offers`. */
  fastestRiderOffers: 5,
  fastestRiderRadiusMeters: 5000,
  fastestRiderWidenRadiusMeters: 8000,
  fastestRiderOfferSeconds: 45,
  /** Rider decline → customer re-picks (no auto-dispatch) */
  autoReassignOnDecline: false,
  /** Foreground GPS refresh while rider is online (seconds). See docs/SCALABILITY.md */
  riderLocationRefreshSeconds: 60,
  /** A rider is offered and can be picked only with a location this recent (F5.2, `rider_location_is_fresh`). */
  riderLocationMaxAgeMinutes: 10,
  /** A rider position is stored only inside the zone or this close to its edge (F5.2, `rider_checked_point`). */
  riderZoneBufferMeters: 1000,
  /** The server skips a rider position sent sooner than this after the last one (`rider_update_location`). */
  riderLocationMinWriteSeconds: 5,
  /** Accepted and not started (confirmed) this long: the server gives the job back (`expire_stale_jobs`). */
  acceptedJobTimeoutMinutes: 30,
  /** A request nobody picked this long is cancelled (`expire_stale_jobs`). */
  unpickedErrandTimeoutMinutes: 120,
  /** Online with no location and no job this long: the server takes the rider offline (`expire_stale_jobs`). */
  riderStaleOfflineMinutes: 30,
  /** Shopping, heading to a Padeliver pickup or delivering with no status change this long: flagged as stuck for ops (admin Errands page). */
  stuckJobAfterMinutes: 120,
  /** KYC files and typed details kept after a rider is deactivated (ADR-055, `kyc_purge_due`). */
  kycRetentionMonthsAfterDeactivation: 12,
  /** App status check (min version + outage notice, design 2026-12-29): at most one fetch per this many seconds. */
  appStatusCheckSeconds: 60,
  /** App status fetch gives up after this long and shows nothing. */
  appStatusTimeoutMs: 5000,
  /** Outage / info notice text is cut to this many characters. */
  appStatusNoticeMaxChars: 280,
  /** Order photos (receipts, proofs, item and chat photos) are removed this long after the errand ends (F7.7, `photo_purge_candidates`). */
  orderPhotoRetentionDays: 90,
  /** Riders handle cash and goods on the road. Mirrored in `rider_save_identity`. */
  riderMinAgeYears: 18,
  /** A customer can report a problem with a delivered errand this long after delivery (F7.4). Mirrored in `customer_report_problem`. */
  problemReportWindowHours: 48,
  /** App lock (F1.12, ADR-042): ask again after this long in the background; sign out after this many wrong PINs. */
  appLock: { relockAfterMinutes: 5, maxPinAttempts: 5, pinLength: 4 },
  /** Customer vouchers (F9.1, ADR-039): defaults for `reward_rules`; ops can change them. Centavos. */
  rewards: {
    welcomeFaceCentavos: 2000,
    welcomeCount: 2,
    welcomeDays: 30,
    comeBackFaceCentavos: 1000,
    comeBackDays: 7,
    everyTenthCapCentavos: 6000,
    everyTenthDays: 30,
    minGoodsCentavos: 5000,
    pairDailyLimit: 2,
    /** Counted deliveries per rider per day (default of `reward_rules.rider_daily_counted_limit`, ops can change it). */
    riderDailyCountedLimit: 6,
    /** Holiday campaign percent-off ceiling (ADR-039, 2026-12-21). Mirrored in SQL checks. */
    maxPercentOff: 50,
    /** Every other voucher (welcome, come back, every 10th, fixed codes) takes at most this share of the fee. Mirrored in `voucher_discount`. */
    nonHolidayMaxPercentOff: 40,
    /** Wrong promo codes per customer per hour before `customer_apply_promo_code` refuses. */
    promoTriesPerHour: 5,
  },
} as const;

export function tierCapForVehicle(tier: VehicleTier): number {
  return PHASE1_BOGO.tierCashCapPhp[tier];
}