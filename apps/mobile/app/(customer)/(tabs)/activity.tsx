import { ErrandStatus, RequestKind, isErrandOpen } from "@norte/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ScrollView, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  Chip,
  EmptyState,
  KitButton,
  Notice,
  Section,
  color,
  space,
  FadeIn,
  staggerDelay,
} from "@/components/kit";
import { LiveErrandCard, PastErrandCard } from "@/features/customer/ActivityCards";
import { activityFilters, groupPast, matchesFilter, type ActivityFilter } from "@/features/customer/activity-list";
import { useAuth } from "@/lib/auth-context";
import { fetchCustomerErrands, type ActivityErrand } from "@/lib/errands";
import { fetchErrandRatingStates } from "@/lib/ratings";
import { useLiveErrands } from "@/lib/use-live-errands";

function openErrand(id: string) {
  router.push({ pathname: "/request", params: { errand: id } } as unknown as Href);
}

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
  const [picked, setPicked] = useState<ActivityFilter>("all");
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

  const filters = activityFilters(errands ?? [], toRate);
  // A filter that just emptied (the last errand was rated) goes back to All.
  const filter = filters.some((f) => f.key === picked) ? picked : "all";
  const shown = (errands ?? []).filter((e) => matchesFilter(e, filter, toRate));
  const open = shown.filter((e) => isErrandOpen(e.status));
  const past = groupPast(shown.filter((e) => !isErrandOpen(e.status)), new Date());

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

      {filters.length > 0 ? (
        <ScrollView
          key="filters"
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -space.xl }}
          contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.xl }}
          accessibilityRole="radiogroup"
          accessibilityLabel="Show"
        >
          {filters.map((f) => (
            <Chip key={f.key} label={f.label} selected={f.key === filter} onPress={() => setPicked(f.key)} />
          ))}
        </ScrollView>
      ) : null}

      {open.length > 0 ? (
        <Section key="open" title="In progress">
          <View style={{ gap: space.md }}>
            {/* The filter is in the key: another filter brings its cards in again, a live update doesn't. */}
            {open.map((e, i) => (
              <FadeIn key={`${filter}:${e.id}`} delay={staggerDelay(i)}>
                <LiveErrandCard errand={e} onOpen={() => openErrand(e.id)} />
              </FadeIn>
            ))}
          </View>
        </Section>
      ) : null}

      {past.map((group) => (
        <Section key={group.title} title={group.title}>
          <View style={{ gap: space.md }}>
            {group.errands.map((e, i) => (
              <FadeIn key={`${filter}:${e.id}`} delay={staggerDelay(i)}>
                <PastErrandCard
                  errand={e}
                  onOpen={() => openErrand(e.id)}
                  // The rating form is on the errand itself.
                  onRate={toRate.has(e.id) ? () => openErrand(e.id) : undefined}
                  onAgain={
                    e.kind === RequestKind.Pabili && e.description?.trim() ? () => orderAgain(e.id) : undefined
                  }
                />
              </FadeIn>
            ))}
          </View>
        </Section>
      ))}
    </AppScreen>
  );
}
