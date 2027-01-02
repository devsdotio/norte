import { PHASE1_BOGO, nextRiderStatus } from "@norte/shared";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  IconTile,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatusPill,
  color,
  space,
  type,
  type IconName,
} from "@/components/kit";
import { pesoFromCentavos } from "@/features/shared/money";
import type { ErrandCustomer, ErrandRow } from "@/lib/errands";
import type { CreditSummary } from "@/lib/rider-credit";
import type { RiderEarnings } from "@/lib/rider-earnings";

import { ADVANCE_LABEL, STATUS_LABEL, secondsLeft } from "./catalog";
import { GoButton, RiderMapLayer, RiderMapWindow, TodayPill, WaitingRing, useRiderMapCenter } from "./RiderHomeMap";
import { CustomerLine } from "./CustomerLine";
import type { HomeState } from "./home-state";
import { IncomingJobCard } from "./IncomingJobCard";
import { JobInfo } from "./JobInfo";
import { JobMap } from "./JobMap";
import { JobTitle } from "./JobTitle";
import { onlineBlockCopy, type OnlineBlock } from "./online-block";
import { WeekBars } from "./WeekBars";
import { weekNote } from "./week-note";

export type RiderHomeViewProps = {
  /** null while the rider profile is loading. */
  tier: number | null;
  /** null until presence is read. */
  online: boolean | null;
  state: HomeState<ErrandRow>;
  /** Picks waiting besides the one shown. */
  morePicks: number;
  nowMs: number;
  customerFor: (job: ErrandRow) => ErrandCustomer | null;
  actingId: string | null;
  jobError: (job: ErrandRow) => string | null;
  onAccept: (job: ErrandRow) => void;
  onDecline: (job: ErrandRow) => void;
  onOpenJobs: () => void;
  /** Known before trying to go online: shown with its fix instead of "Go online". */
  stop: OnlineBlock | null;
  credit: CreditSummary | null;
  onFix: (reason: OnlineBlock) => void;
  goingOnline: boolean;
  onGoOnline: () => void;
  /** Tapping the status chip while online. */
  onGoOffline: () => void;
  earnings: RiderEarnings | null;
  onOpenPast: () => void;
  error: string | null;
  locationProblem: string | null;
  /** Offer background location (F5.3): Android, online, "Allow all the time" not given yet. */
  offerBackgroundLocation?: boolean;
  onAllowBackgroundLocation?: () => void;
  /** Both services are off, so no job can reach this rider. */
  servicesOff: boolean;
  /** Shop is on but cash on hand is ₱0: the server sends no orders the rider would have to front. */
  shopNeedsCash: boolean;
  onOpenAccount: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  /** The cash-on-hand card (it owns its data). */
  cash?: ReactNode;
};

/** Height of the logo row that stays pinned at the top while the page scrolls (below the status bar). */
const PINNED_HEADER = 72;

/**
 * Rider Home, layout only. The header is a map of the rider's area with today's figures and the one thing to do now
 * (go online, fix what stops it, or wait) in the middle; a new request or the current job comes first below it, then
 * the week. The screen in (rider)/(tabs)/home owns the data.
 */
export function RiderHomeView(p: RiderHomeViewProps) {
  const me = useRiderMapCenter();
  const today = p.earnings?.today;
  // What to show under the map now (a request, the job, or why going online is blocked); nothing leaves no gap.
  const now = nowSection(p);
  return (
    <AppScreen
      headerPinnedHeight={PINNED_HEADER}
      refreshing={p.refreshing}
      onRefresh={p.onRefresh}
      header={
        <AppHeader
          brand
          tone="blue"
          titleInBrandRow
          background={<RiderMapLayer {...me} compact={p.state.kind === "pick"} />}
          eyebrow={p.tier != null ? `Tier ${p.tier} rider` : "Rider"}
          eyebrowIcon={p.online ? "radio" : "power"}
          eyebrowIconTone={p.online ? "success" : "muted"}
          title={p.online == null ? "Getting your status…" : p.online ? "You're online" : "You're offline"}
          onTitlePress={p.online && !p.goingOnline ? p.onGoOffline : undefined}
          titleActionLabel="You're online. Go offline"
        >
          <RiderMapWindow
            compact={p.state.kind === "pick"}
            pill={
              <TodayPill
                earned={today ? pesoFromCentavos(today.earnedCentavos) : "—"}
                jobs={today ? String(today.jobs) : "—"}
              />
            }
          >
            <OnMap {...p} />
          </RiderMapWindow>
        </AppHeader>
      }
    >
      {p.error ? <Notice key="error">{p.error}</Notice> : null}
      {p.locationProblem ? <Notice key="location">{`Customers can't see where you are. ${p.locationProblem}`}</Notice> : null}
      {p.offerBackgroundLocation ? (
        // Google Play's prominent disclosure: say what is collected and when before asking for "all the time".
        <Card key="background-location" flush>
          <ListRow
            icon="location-outline"
            label="Stay online with Norte closed"
            detail={`While you're online, Norte uses your location even when the app is closed or not in use, so customers near you can book you. Tap, then choose "Allow all the time". Without it, customers stop seeing you ${PHASE1_BOGO.riderLocationMaxAgeMinutes} minutes after you leave the app.`}
            divider={false}
            onPress={p.onAllowBackgroundLocation}
          />
        </Card>
      ) : null}
      {p.servicesOff ? (
        <Card key="services" flush>
          <ListRow
            icon="alert-circle-outline"
            label="Your services are off"
            detail="Turn on Shop or Delivery to get jobs."
            divider={false}
            onPress={p.onOpenAccount}
          />
        </Card>
      ) : null}

      {now ? <View key="now">{now}</View> : null}

      {/* With a request or a job, that is the thing to do; cash is changed in Account. */}
      {p.cash && p.state.kind !== "pick" && p.state.kind !== "job" ? <View key="cash">{p.cash}</View> : null}

      <Section key="week" title="This week" action={{ label: "Past jobs", onPress: p.onOpenPast }}>
        <Card style={styles.today}>
          <Figure icon="wallet-outline" label="You earned" value={p.earnings ? pesoFromCentavos(p.earnings.week.earnedCentavos) : "—"} />
          <View style={styles.rule} />
          <Figure icon="checkmark-done-outline" label="Jobs done" value={p.earnings ? String(p.earnings.week.jobs) : "—"} />
        </Card>
      </Section>

      {p.earnings ? (
        <Section key="days" title="Day by day" hint={weekNote(p.earnings.days, p.earnings.weekday)}>
          <WeekBars days={p.earnings.days} today={p.earnings.weekday} />
        </Section>
      ) : null}
    </AppScreen>
  );
}

/** The middle of the map: the one thing to do now when there is no job or request to show below. */
function OnMap(p: RiderHomeViewProps) {
  switch (p.state.kind) {
    case "loading":
      return <WaitingRing title="Checking for jobs…" />;
    case "waiting":
      return <WaitingRing art="tracking" title="Waiting for a customer" body={
            p.shopNeedsCash ? "Set your cash below to get Shop orders." : "Your phone buzzes when someone picks you."
          } />;
    case "offline": {
      const stop = p.stop ? onlineBlockCopy(p.stop, p.credit) : null;
      const reason = p.stop;
      return stop && reason ? (
        <GoButton icon={stop.icon} caption={stop.fix} onPress={() => p.onFix(reason)} />
      ) : (
        <GoButton label="GO" caption="Go online" busy={p.goingOnline} onPress={p.onGoOnline} />
      );
    }
    case "pick":
      // The request comes right under the map, which shrinks for it.
      return null;
    case "job":
      return <WaitingRing art="delivery" title="You're on a job" />;
  }
}

function nowSection(p: RiderHomeViewProps) {
  switch (p.state.kind) {
    case "loading":
      return null;
    case "pick": {
      const job = p.state.job;
      return (
        <Section
          title="New request"
          action={p.morePicks > 0 ? { label: `${p.morePicks} more`, onPress: p.onOpenJobs } : undefined}
        >
          <IncomingJobCard
            job={job}
            main
            customer={p.customerFor(job)}
            remaining={secondsLeft(job.confirmExpiresAt, p.nowMs)}
            acting={p.actingId === job.id}
            locked={p.actingId != null}
            error={p.jobError(job)}
            onAccept={() => p.onAccept(job)}
            onDecline={() => p.onDecline(job)}
          />
        </Section>
      );
    }
    case "job": {
      const job = p.state.job;
      const next = nextRiderStatus(job.status, job.kind);
      // Receipt and cash have their own steps on the job; the rest is named like its button there.
      const step =
        job.status === "purchasing"
          ? "Photograph the receipt, then head out"
          : job.status === "in_transit"
            ? "Take the drop-off photo and collect the cash"
            : next
              ? (ADVANCE_LABEL[next] ?? null)
              : null;
      return (
        <Section title="Your job">
          <Card style={{ gap: space.lg }}>
            <StatusPill tone="graphite" label={STATUS_LABEL[job.status] ?? job.status} />
            <JobTitle job={job} lines={2} />
            <View style={{ gap: space.md }}>
              <CustomerLine customer={p.customerFor(job)} />
              <JobInfo icon="location-outline">{job.dropoffLandmark}</JobInfo>
              {step ? <JobInfo icon="arrow-forward-circle-outline">{`Next: ${step}`}</JobInfo> : null}
            </View>
            <JobMap job={job} navigate />
            <KitButton variant="accent" label="Open job" icon="arrow-forward" onPress={p.onOpenJobs} />
          </Card>
        </Section>
      );
    }
    case "waiting":
      return (
        <Notice tone="info">
          {`Customers near you can pick you now. Keep Norte open: after ${PHASE1_BOGO.riderLocationMaxAgeMinutes} minutes closed, customers can't pick you.`}
        </Notice>
      );
    case "offline": {
      // The button is on the map. Here only what stops going online, and why; plain offline needs no card.
      const stop = p.stop ? onlineBlockCopy(p.stop, p.credit) : null;
      return stop ? (
        <Card>
          <EmptyState icon={stop.icon} title={stop.title} body={stop.body} />
        </Card>
      ) : null;
    }
  }
}

function Figure({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label}: ${value}`}>
      <IconTile icon={icon} />
      <View style={styles.figureText}>
        <Text style={styles.figureLabel}>{label}</Text>
        <Text style={styles.figureValue} numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  today: {
    flexDirection: "row",
    gap: space.lg,
  },
  rule: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: color.border,
  },
  figure: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  figureText: {
    flex: 1,
    minWidth: 0,
  },
  figureLabel: {
    ...type.caption,
    color: color.textMuted,
  },
  figureValue: {
    ...type.title,
    color: color.text,
    marginTop: space.xs,
  },
});
