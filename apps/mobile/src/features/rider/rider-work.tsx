import {
  KycStatus,
  PHASE1_BOGO,
  riderAreaAccess,
  type EarningsSummary,
  type RiderArea,
} from "@norte/shared";
import { router, useFocusEffect, useSegments, type Href } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Linking, Platform } from "react-native";

import { Dialog, KitButton } from "@/components/kit";
import { confirmAction, showNotice } from "@/lib/confirm";
import {
  acceptErrand,
  acceptOffer,
  declineErrand,
  declineOffer,
  fetchActiveErrands,
  fetchErrandCustomer,
  fetchIncomingErrands,
  fetchOpenOffers,
  type ErrandCustomer,
  type ErrandRow,
} from "@/lib/errands";
import { haptics } from "@/lib/haptics";
import { fetchCreditSummary, type CreditSummary } from "@/lib/rider-credit";
import { fetchEarnings } from "@/lib/rider-earnings";
import { primedRiderStep } from "@/lib/rider-entry";
import { onPushArrived } from "@/lib/open-chat";
import { readRiderGps } from "@/lib/rider-location";
import { openRiderTab } from "@/lib/rider-nav";
import {
  declareRiderCashPhp,
  fetchBogoZoneId,
  fetchOwnRiderPresence,
  pushRiderLocation,
  setRiderOnline,
  type RiderPresenceRow,
} from "@/lib/rider-presence";
import { fetchOwnRiderProfile, setRiderServiceToggles, type RiderProfileRow } from "@/lib/rider-profile";
import { useLiveErrands } from "@/lib/use-live-errands";
import { useRiderBackgroundLocation } from "@/lib/rider-background-location";
import { useRiderLocationSync } from "@/lib/use-rider-location-sync";

import { DeclineJobDialog } from "./DeclineJobDialog";
import { takeNewPicks } from "./new-picks";
import { onlineBlock, onlineBlockCopy, type OnlineBlock } from "./online-block";
import { alertNewPick } from "./pick-alert";

/** How often to re-check a pick waiting for confirm (see useLiveErrands). */
const INCOMING_POLL_MS = 15_000;

type Busy = "online" | "cash" | "services" | "loc";

export type RiderWork = {
  /** Which rider screens this account may use; null until known. */
  area: RiderArea | null;
  /** The first read failed and nothing is known about this rider. */
  unreadable: boolean;
  profile: RiderProfileRow | null;
  presence: RiderPresenceRow | null;
  /** Null until the presence row is read. */
  online: boolean | null;
  /** Commission credit (ADR-028); null while loading or if it couldn't be read. */
  credit: CreditSummary | null;
  earnings: EarningsSummary | null;
  /** Picks waiting for this rider; null until first read. */
  incoming: ErrandRow[] | null;
  active: ErrandRow[];
  customers: Record<string, ErrandCustomer | null>;
  loadError: string | null;
  refreshing: boolean;
  busy: Busy | null;
  /** The job being accepted or declined. */
  actingId: string | null;
  /** What went wrong on a job, shown beside its buttons. */
  jobErrors: Record<string, string>;
  setJobError: (jobId: string, message: string | null) => void;
  /** Why the position isn't reaching customers, while online. */
  locationProblem: string | null;
  /** Offer "stay online with Norte closed" (Android, online, background location not allowed yet). */
  offerBackgroundLocation: boolean;
  allowBackgroundLocation: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Re-reads jobs, and the balances a job changes. */
  jobsChanged: () => Promise<void>;
  /** What stops this rider from going online, when it's known before trying. */
  stop: OnlineBlock | null;
  /** Opens whatever fixes `reason` (top up, the application, phone settings). */
  fixBlock: (reason: OnlineBlock) => void;
  toggleOnline: () => Promise<void>;
  accept: (job: ErrandRow) => Promise<boolean>;
  decline: (job: ErrandRow) => Promise<void>;
  saveCash: (php: number) => Promise<{ error?: string }>;
  toggleService: (kind: "pabili" | "padeliver", next: boolean) => Promise<{ error?: string }>;
  sendLocation: () => Promise<string>;
};

const RiderWorkContext = createContext<RiderWork | null>(null);

export function useRiderWork(): RiderWork {
  const work = useContext(RiderWorkContext);
  if (!work) throw new Error("useRiderWork needs RiderWorkProvider (the rider tabs layout)");
  return work;
}

const jobsKey = (rows: readonly ErrandRow[]) => rows.map((row) => `${row.id}:${row.status}`).join(",");

/**
 * The one owner of a rider's work (F5.7): profile, presence, credit, jobs, earnings, the location sync and the new-job
 * alert. It sits in the tabs layout, so nothing stops or runs twice when another tab is open.
 */
export function RiderWorkProvider({ userId, children }: { userId: string; children: ReactNode }) {
  // Right after sign-in the step just resolved for Home is trusted, so Home draws at once under the splash.
  const [primedHome] = useState(() => primedRiderStep(userId) === "home");
  /** undefined = not read yet; null = no rider row. */
  const [profile, setProfile] = useState<RiderProfileRow | null | undefined>(undefined);
  const [presence, setPresence] = useState<RiderPresenceRow | null | undefined>(undefined);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [credit, setCredit] = useState<CreditSummary | null>(null);
  const [earnings, setEarnings] = useState<EarningsSummary | null>(null);
  const [incoming, setIncoming] = useState<ErrandRow[] | null>(null);
  const [active, setActive] = useState<ErrandRow[] | null>(null);
  const [customers, setCustomers] = useState<Record<string, ErrandCustomer | null>>({});
  const [riderError, setRiderError] = useState<string | null>(null);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  // The request being declined (its reason dialog is open) and why the last try failed.
  const [declining, setDeclining] = useState<ErrandRow | null>(null);
  const [declineError, setDeclineError] = useState<string | null>(null);
  const [jobErrors, setJobErrors] = useState<Record<string, string>>({});
  const [locationProblem, setLocationProblem] = useState<string | null>(null);
  const [block, setBlock] = useState<OnlineBlock | null>(null);

  const segments = useSegments() as string[];
  const segmentsRef = useRef(segments);
  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  const loadRider = useCallback(async () => {
    try {
      const [prof, pres, zone] = await Promise.all([
        fetchOwnRiderProfile(userId),
        fetchOwnRiderPresence(userId),
        fetchBogoZoneId(),
      ]);
      setProfile(prof);
      setPresence(pres);
      setZoneId(zone);
      setRiderError(null);
    } catch (err: unknown) {
      // What was read before stays on screen: a signal drop must not empty a working rider's app.
      setRiderError(err instanceof Error ? err.message : "We couldn't load your rider details. Pull down to try again.");
    }
    // Credit and earnings on their own: if one can't load, the rest still works.
    void fetchCreditSummary().then(setCredit, () => setCredit(null));
    void fetchEarnings(userId).then(setEarnings, () => undefined);
  }, [userId]);

  const seenPicks = useRef<Set<string> | null>(null);
  const lastJobs = useRef<string | null>(null);
  const jobsRead = useRef(0);
  // Fetched once per job: live updates reload the lists often, and the track record doesn't change mid-errand.
  const customersAsked = useRef(new Set<string>());

  /** `quiet`: a live update or a poll; an error then doesn't replace what is on screen. */
  const loadJobs = useCallback(
    async (quiet: boolean) => {
      const read = ++jobsRead.current;
      const [picks, jobs, offers] = await Promise.all([
        fetchIncomingErrands(userId),
        fetchActiveErrands(userId),
        fetchOpenOffers(),
      ]);
      // A newer read is on its way or already shown.
      if (read !== jobsRead.current) return;
      if (picks.error || jobs.error || !picks.errands || !jobs.errands) {
        if (!quiet) setJobsError(picks.error ?? jobs.error ?? "We couldn't load your jobs. Pull down to try again.");
        return;
      }
      // F2.8: Fastest rider offers come first (45 s window), then customer picks.
      const openOffers = offers.error ? [] : (offers.errands ?? []);
      const incomingRows = [...openOffers, ...picks.errands];
      setJobsError(null);
      setIncoming(incomingRows);
      setActive(jobs.errands);

      const rows = [...incomingRows, ...jobs.errands];
      const key = jobsKey(rows);
      // A job taken, finished or cancelled also moves float, credit and earnings.
      if (lastJobs.current !== null && lastJobs.current !== key) void loadRider();
      lastJobs.current = key;

      for (const row of rows) {
        // Offers too (F2.8): while the offer is open the rider reads who is asking, to check them before accepting.
        if (customersAsked.current.has(row.id)) continue;
        customersAsked.current.add(row.id);
        void fetchErrandCustomer(row.id).then((customer) => {
          // Nothing back (offline, or not readable yet): ask again on the next load.
          if (!customer) customersAsked.current.delete(row.id);
          else setCustomers((prev) => ({ ...prev, [row.id]: customer }));
        });
      }

      // Picks already there when the app opened are on screen; only later ones buzz.
      const opening = seenPicks.current === null;
      seenPicks.current ??= new Set();
      const fresh = takeNewPicks(seenPicks.current, incomingRows);
      if (!opening && fresh.length > 0) {
        alertNewPick();
        // Home and Jobs already show it; from anywhere else, open Jobs so it's confirmed in time.
        const here = segmentsRef.current;
        const showing = here[0] === "(rider)" && here[1] === "(tabs)" && (here[2] === "home" || here[2] === "jobs");
        if (!showing) openRiderTab("/(rider)/(tabs)/jobs", here);
      }
    },
    [userId, loadRider],
  );

  // On arrival, and again when a screen on top (Credit) closes.
  useFocusEffect(
    useCallback(() => {
      void loadRider();
      void loadJobs(false);
    }, [loadRider, loadJobs]),
  );

  // F5.6: picks and status changes show up without refreshing. A pick the customer cancels removes this rider from the
  // errand, which Realtime can't tell them (RLS), so poll while a pick is waiting for confirm.
  useLiveErrands({ riderId: userId }, () => void loadJobs(true), {
    // F2.8: while online, check for Fastest rider offers even when no pick is waiting.
    pollMs: incoming && incoming.length > 0 ? INCOMING_POLL_MS : presence?.online ? 30_000 : undefined,
  });

  // A push may be a Fastest rider offer, which sends no live update: read it now, its window is short.
  useEffect(() => onPushArrived(() => void loadJobs(true)), [loadJobs]);

  // Back in the foreground: presence, credit and "today" may have moved on (useLiveErrands re-reads the jobs).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadRider();
    });
    return () => sub.remove();
  }, [loadRider]);

  const online = presence === undefined ? null : (presence?.online ?? false);
  const kycApproved = profile?.kycStatus === KycStatus.Approved;

  const onSyncError = useCallback((message: string) => setLocationProblem(message), []);
  const onSynced = useCallback(() => setLocationProblem(null), []);
  // F5.3: on Android with "Allow all the time", a background service sends the position; otherwise the foreground
  // watcher does, while the app is open.
  const background = useRiderBackgroundLocation({
    online,
    kycApproved: profile === undefined ? null : kycApproved,
    onProblem: onSyncError,
    onOk: onSynced,
  });
  useRiderLocationSync(online === true && kycApproved && !background.running, onSyncError, onSynced);

  const area: RiderArea | null =
    profile === undefined
      ? primedHome
        ? "home"
        : null
      : kycApproved || active !== null || profile === null
        ? riderAreaAccess(profile?.kycStatus, (active ?? []).length > 0)
        : null;

  const setJobError = useCallback((jobId: string, message: string | null) => {
    setJobErrors((prev) => {
      if (!message && !(jobId in prev)) return prev;
      const next = { ...prev };
      if (message) next[jobId] = message;
      else delete next[jobId];
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadRider(), loadJobs(false)]);
    setRefreshing(false);
  }, [loadRider, loadJobs]);

  const jobsChanged = useCallback(async () => {
    await Promise.all([loadRider(), loadJobs(false)]);
  }, [loadRider, loadJobs]);

  const stop = profile === undefined ? null : onlineBlock({ kycApproved, zoneReady: zoneId != null, credit });

  async function goOnline() {
    if (stop || !zoneId) {
      haptics.warning();
      setBlock(stop ?? "no_zone");
      return;
    }
    setBusy("online");
    const gps = await readRiderGps({ precise: true });
    if (!gps.coords) {
      setBusy(null);
      haptics.warning();
      setBlock(gps.denied ? "location_denied" : "location_off");
      return;
    }
    const result = await setRiderOnline({ online: true, zoneId, lng: gps.coords.lng, lat: gps.coords.lat });
    setBusy(null);
    if (result.error) {
      haptics.error();
      showNotice({ title: "Couldn't go online", message: result.error });
      return;
    }
    haptics.success();
    setLocationProblem(null);
    if (result.presence) setPresence(result.presence);
    void loadJobs(true);
  }

  async function goOffline() {
    if ((active ?? []).length > 0) {
      const sure = await confirmAction({
        title: "Go offline during a job?",
        message: "You won't get new jobs. You still need to finish the one you have.",
        confirmLabel: "Go offline",
      });
      if (!sure) return;
    }
    setBusy("online");
    const result = await setRiderOnline({ online: false, zoneId: zoneId ?? "" });
    setBusy(null);
    if (result.error) {
      haptics.error();
      showNotice({ title: "Couldn't go offline", message: result.error });
      return;
    }
    setLocationProblem(null);
    if (result.presence) setPresence(result.presence);
  }

  async function toggleOnline() {
    // Not known yet, or already on its way.
    if (online === null || busy === "online") return;
    await (online ? goOffline() : goOnline());
  }

  async function accept(job: ErrandRow) {
    setActingId(job.id);
    setJobError(job.id, null);
    const result = job.offerId ? await acceptOffer(job.offerId) : await acceptErrand(job.id);
    if (result.error) {
      setActingId(null);
      haptics.error();
      setJobError(job.id, result.error);
      return false;
    }
    haptics.success();
    await jobsChanged();
    setActingId(null);
    return true;
  }

  // Declining hands the request back to the customer and can't be undone: the dialog asks why first (F2.3).
  async function decline(job: ErrandRow) {
    if (job.offerId) {
      const sure = await confirmAction({
        title: "Decline this offer?",
        message: "Another rider can take it while the offer is open.",
        confirmLabel: "Decline",
      });
      if (!sure) return;
      setActingId(job.id);
      setJobError(job.id, null);
      const result = await declineOffer(job.offerId);
      setActingId(null);
      if (result.error) {
        haptics.error();
        setJobError(job.id, result.error);
        return;
      }
      setIncoming((prev) => (prev ?? []).filter((row) => row.id !== job.id));
      return;
    }
    setDeclineError(null);
    setDeclining(job);
  }

  async function submitDecline(job: ErrandRow, reason: string) {
    setActingId(job.id);
    setJobError(job.id, null);
    setDeclineError(null);
    const result = await declineErrand(job.id, reason);
    setActingId(null);
    if (result.error) {
      haptics.error();
      setDeclineError(result.error);
      return;
    }
    setDeclining(null);
    setIncoming((prev) => (prev ?? []).filter((row) => row.id !== job.id));
  }

  async function saveCash(php: number) {
    setBusy("cash");
    const result = await declareRiderCashPhp(php);
    setBusy(null);
    if (result.error) {
      haptics.error();
      return { error: result.error };
    }
    haptics.success();
    if (result.presence) setPresence(result.presence);
    return {};
  }

  async function toggleService(kind: "pabili" | "padeliver", next: boolean) {
    if (!profile) return {};
    setBusy("services");
    const result = await setRiderServiceToggles({
      pabiliEnabled: kind === "pabili" ? next : profile.pabiliEnabled,
      padeliverEnabled: kind === "padeliver" ? next : profile.padeliverEnabled,
    });
    setBusy(null);
    if (result.error) return { error: result.error };
    if (result.profile) setProfile(result.profile);
    return {};
  }

  async function sendLocation(): Promise<string> {
    if (!online) return "Go online first to share your location with customers.";
    setBusy("loc");
    const gps = await readRiderGps();
    const result = gps.coords ? await pushRiderLocation(gps.coords.lng, gps.coords.lat) : { error: gps.error };
    setBusy(null);
    if (!gps.coords || result.error) {
      return result.error ?? "We couldn't find your location. Check that location is turned on.";
    }
    setLocationProblem(null);
    if ("presence" in result && result.presence) setPresence(result.presence);
    const accuracy = gps.coords.accuracyMeters;
    return accuracy != null
      ? `Updated (±${Math.round(accuracy)} m). Refreshes every ${PHASE1_BOGO.riderLocationRefreshSeconds}s while online.`
      : "Location updated.";
  }

  const copy = useMemo(() => (block ? onlineBlockCopy(block, credit) : null), [block, credit]);

  function fixBlock(reason: OnlineBlock) {
    setBlock(null);
    if (reason === "not_verified") router.push("/(rider)/onboarding/review" as Href);
    else if (reason === "low_credit") router.push("/(rider)/credit" as Href);
    else if (reason === "no_zone") void loadRider();
    else if (reason === "location_off" && Platform.OS === "android") {
      // The phone's own location switch, not Norte's permission page.
      void Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS").catch(() => Linking.openSettings());
    } else void Linking.openSettings();
  }

  const work: RiderWork = {
    area,
    unreadable: area === null && (riderError ?? jobsError) !== null,
    profile: profile ?? null,
    presence: presence ?? null,
    online,
    credit,
    earnings,
    incoming,
    active: active ?? [],
    customers,
    loadError: riderError ?? jobsError,
    refreshing,
    busy,
    actingId,
    jobErrors,
    setJobError,
    locationProblem: online ? locationProblem : null,
    offerBackgroundLocation: background.canOffer,
    allowBackgroundLocation: background.allow,
    refresh,
    jobsChanged,
    stop,
    fixBlock,
    toggleOnline,
    accept,
    decline,
    saveCash,
    toggleService,
    sendLocation,
  };

  return (
    <RiderWorkContext.Provider value={work}>
      {children}
      <DeclineJobDialog
        job={declining}
        busy={declining != null && actingId === declining.id}
        error={declineError}
        onSubmit={(reason) => declining && void submitDecline(declining, reason)}
        onClose={() => setDeclining(null)}
      />
      <Dialog
        visible={copy !== null}
        icon={copy?.icon}
        title={copy?.title ?? ""}
        body={copy?.body}
        onDismiss={() => setBlock(null)}
        actions={
          <>
            <KitButton variant="accent" label={copy?.fix ?? ""} onPress={() => block && fixBlock(block)} />
            <KitButton variant="quiet" label="Not now" onPress={() => setBlock(null)} />
          </>
        }
      />
    </RiderWorkContext.Provider>
  );
}
