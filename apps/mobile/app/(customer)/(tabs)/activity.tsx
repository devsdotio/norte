import { ErrandStatus, RequestKind, centavosToPhp, isErrandOpen } from "@norte/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatusPill,
  color,
} from "@/components/kit";
import { peso, statusLabel } from "@/features/customer/catalog";
import { useAuth } from "@/lib/auth-context";
import { fetchCustomerErrands, type ActivityErrand } from "@/lib/errands";
import { fetchErrandRatingStates } from "@/lib/ratings";
import { useLiveErrands } from "@/lib/use-live-errands";

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

function openErrand(id: string) {
  router.push({ pathname: "/request", params: { errand: id } } as unknown as Href);
}

/** How many "Order again" rows Activity shows. */
const ORDER_AGAIN_ROWS = 3;

/** A new order prefilled from this one, opened at the review (spec 2026-12-19-pabili-flow-v3). */
function orderAgain(id: string) {
  router.push({ pathname: "/request", params: { again: id } } as unknown as Href);
}

/** F5.6 — the customer's errands, newest first; open ones update live. */
export default function ActivityScreen() {
  const { user } = useAuth();
  const [errands, setErrands] = useState<ActivityErrand[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // F7.3 — delivered errands the customer can still rate.
  const [toRate, setToRate] = useState<Set<string>>(new Set());
  const loaded = useRef(false);

  const load = useCallback(
    async (quiet: boolean) => {
      if (!user) return;
      if (!quiet) setRefreshing(true);
      const result = await fetchCustomerErrands(user.id);
      if (!quiet) setRefreshing(false);
      if (result.error) {
        // A failed live update keeps the list on screen; say so only if there's none.
        if (!quiet || !loaded.current) setError(result.error);
        return;
      }
      loaded.current = true;
      setError(null);
      setErrands(result.errands ?? []);
      // Only recent delivered errands can still be rated (7 days): ask about the newest few.
      const delivered = (result.errands ?? [])
        .filter((e) => e.status === ErrandStatus.Delivered)
        .slice(0, 20)
        .map((e) => e.id);
      const states = await fetchErrandRatingStates(delivered);
      if (states.states) setToRate(new Set(states.states.filter((x) => x.canRate).map((x) => x.errandId)));
    },
    [user],
  );

  // Reload each time the tab is shown (a new errand may have been made), and
  // listen live only while it is on screen: tabs stay mounted, and an idle
  // channel per customer would count against Realtime limits (SCALABILITY.md).
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void load(true);
      return () => setFocused(false);
    }, [load]),
  );
  useLiveErrands(user && focused ? { customerId: user.id } : null, () => void load(true));

  const open = (errands ?? []).filter((e) => isErrandOpen(e.status));
  const past = (errands ?? []).filter((e) => !isErrandOpen(e.status));
  // "Order again": the last few finished Pabili orders, one per set of items, newest first. A row of its own
  // (not a button inside the errand's row), so it's one big tap to a prefilled review.
  const again = past
    .filter((e) => e.kind === RequestKind.Pabili && (e.description ?? "").trim() !== "")
    .filter(
      (e, i, all) =>
        all.findIndex((x) => x.description?.trim().toLowerCase() === e.description?.trim().toLowerCase()) === i,
    )
    .slice(0, ORDER_AGAIN_ROWS);

  const row = (e: ActivityErrand, last: boolean) => (
    <ListRow
      key={e.id}
      icon="bag-handle-outline"
      label={e.description ?? (e.kind === RequestKind.Padeliver ? "Delivery" : "Shop")}
      detail={`${statusLabel(e.status)} · ${peso(centavosToPhp(e.deliveryFeeCentavos))} delivery · ${whenLabel(e.createdAt)}`}
      onPress={() => openErrand(e.id)}
      right={toRate.has(e.id) ? <StatusPill tone="coral" icon="star" label="Rate rider" /> : undefined}
      accessibilityHint={toRate.has(e.id) ? "Opens the errand so you can rate your rider" : undefined}
      divider={!last}
    />
  );

  return (
    <AppScreen
      pinHeader
      stickyColor={color.blue}
      refreshing={refreshing}
      onRefresh={() => void load(false)}
      header={<AppHeader tone="blue" eyebrow="Your errands" title="Activity" />}
    >
      {error ? <Notice key="error">{error}</Notice> : null}

      {errands == null && !error ? (
        <Card key="loading">
          <EmptyState icon="receipt-outline" loading title="Loading your errands…" />
        </Card>
      ) : null}

      {errands != null && errands.length === 0 ? (
        <Card key="empty">
          <EmptyState
            icon="receipt-outline"
            art={<NorteArt name="empty" size={180} label="" />}
            title="No errands yet"
            body="Requests you make show up here with their status and receipt."
            action={
              <KitButton icon="basket-outline" label="Start a shop request" onPress={() => router.navigate("/")} />
            }
          />
        </Card>
      ) : null}

      {again.length > 0 ? (
        <Section key="again" title="Order again" hint="Same items, budget and drop-off. You check it before it's sent.">
          <Card>
            {again.map((e, i) => (
              <ListRow
                key={`again-${e.id}`}
                icon="refresh"
                iconTone="coral"
                label={e.description ?? "Shop"}
                detail={`Budget ${peso(centavosToPhp(e.estimatedGoodsCentavos))}`}
                onPress={() => orderAgain(e.id)}
                accessibilityHint="Opens a new order with these items, ready to check"
                divider={i < again.length - 1}
              />
            ))}
          </Card>
        </Section>
      ) : null}

      {open.length > 0 ? (
        <Section key="open" title="In progress">
          <Card>{open.map((e, i) => row(e, i === open.length - 1))}</Card>
        </Section>
      ) : null}

      {past.length > 0 ? (
        <Section key="past" title="Past">
          <Card>{past.map((e, i) => row(e, i === past.length - 1))}</Card>
        </Section>
      ) : null}
    </AppScreen>
  );
}
