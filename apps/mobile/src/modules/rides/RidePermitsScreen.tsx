import { manilaToday, ridePermitNeedsExpiry, type RideType } from "@norte/shared";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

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
  formatLongDate,
  space,
} from "@/components/kit";
import {
  captureRidePermitPhoto,
  fetchFranchiseZones,
  fetchMyRidePermits,
  ridePermitChecklist,
  rideTypeStatus,
  uploadRidePermit,
  type FranchiseZone,
  type RidePermitChecklistRow,
  type RidePermitRow,
  type RideProfile,
} from "@/lib/ride-permits";
import { openRiderTab } from "@/lib/rider-nav";

import { ApplySheet } from "./ApplySheet";
import {
  PERMIT_ICON,
  PERMIT_STATE_PILL,
  RIDES_NOT_OPEN,
  RIDE_TYPES,
  RIDE_TYPE_ICON,
  RIDE_TYPE_LABEL,
  statusLabel,
} from "./catalog";
import { PermitSheet } from "./PermitSheet";

function permitDetail(row: RidePermitChecklistRow): string {
  const date = row.expiresOn ? formatLongDate(row.expiresOn) : null;
  switch (row.state) {
    case "missing":
      return row.hint;
    case "rejected":
      return row.reviewNote ? `Not accepted: ${row.reviewNote}` : "Not accepted. Take it again.";
    case "expired":
      return date ? `Expired ${date}. Upload a current one.` : "Add the expiry date and take it again.";
    case "pending":
      return date ? `Waiting for review · expires ${date}` : "Waiting for review";
    case "approved":
      return date ? `Expires ${date}` : "Approved";
  }
}

/** F4.1 Pasakay: apply for tricycle or motorcycle rides and upload the permits each needs. */
export function RidePermitsScreen() {
  const [profiles, setProfiles] = useState<RideProfile[]>([]);
  const [permits, setPermits] = useState<RidePermitRow[]>([]);
  const [zones, setZones] = useState<FranchiseZone[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState<RideType | null>(null);
  const [open, setOpen] = useState<{ rideType: RideType; row: RidePermitChecklistRow } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const busy = busyKey != null;
  const [sheetError, setSheetError] = useState<string | null>(null);
  const today = manilaToday(new Date());

  const refresh = useCallback(async () => {
    try {
      const [mine, towns] = await Promise.all([fetchMyRidePermits(), fetchFranchiseZones()]);
      setProfiles(mine.profiles);
      setPermits(mine.permits);
      setZones(towns);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "We couldn't load your ride papers. Pull down to refresh.");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  async function takePhoto(rideType: RideType, row: RidePermitChecklistRow, expiresOn: string | null) {
    if (busyKey) return false;
    setSheetError(null);
    // Busy from the first tap: a double tap must not open the camera or upload twice.
    setBusyKey(`${rideType}:${row.kind}`);
    const picked = await captureRidePermitPhoto();
    if (!picked) {
      setBusyKey(null);
      setSheetError("Camera permission denied or capture cancelled. Every photo must be taken now, in the app.");
      return false;
    }
    const result = await uploadRidePermit({ rideType, kind: row.kind, expiresOn, uri: picked.uri });
    setBusyKey(null);
    if (result.error) {
      setSheetError(result.error);
      return false;
    }
    await refresh();
    return true;
  }

  async function onRow(rideType: RideType, row: RidePermitChecklistRow) {
    setSheetError(null);
    if (ridePermitNeedsExpiry(row.kind) || row.state === "rejected") {
      setOpen({ rideType, row });
      return;
    }
    // No expiry to choose: straight to the camera, as on the documents screen.
    setOpen(null);
    const ok = await takePhoto(rideType, row, null);
    if (!ok) setOpen({ rideType, row });
  }

  const applyingProfile = applying ? (profiles.find((p) => p.rideType === applying) ?? null) : null;

  return (
    <AppScreen
      pinHeader
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      header={
        <AppHeader
          tone="blue"
          compact
          eyebrow="Rider"
          title="Passenger rides"
          onBack={() =>
            router.canGoBack() ? router.back() : openRiderTab("/(rider)/(tabs)/rider-account", ["(rider)"])
          }
        />
      }
    >
      {error ? <Notice>{error}</Notice> : null}

      {!loaded ? (
        <Card>
          <EmptyState icon="document-text-outline" loading title="Loading your ride papers…" />
        </Card>
      ) : (
        RIDE_TYPES.map((rideType) => {
          const profile = profiles.find((p) => p.rideType === rideType) ?? null;
          const rows = profile ? ridePermitChecklist(profile, permits, today) : [];
          const status = rideTypeStatus(profile, rows);
          return (
            <Section key={rideType} title={RIDE_TYPE_LABEL[rideType]} hint={RIDES_NOT_OPEN}>
              <Card flush>
                <ListRow
                  icon={RIDE_TYPE_ICON[rideType]}
                  iconTone="coral"
                  label={statusLabel(status, formatLongDate)}
                  detail={
                    profile
                      ? `${profile.isUnitOwner ? "Your own unit" : "Driven for an operator"}${
                          profile.franchiseZoneId
                            ? ` · ${zones.find((z) => z.id === profile.franchiseZoneId)?.name ?? "Franchise town"} · up to ${profile.passengerLimit}`
                            : ""
                        }`
                      : "Apply to get your papers checked."
                  }
                  divider={false}
                  right={
                    <KitButton
                      variant="quiet"
                      label={profile ? "Edit" : "Apply"}
                      onPress={() => setApplying(rideType)}
                    />
                  }
                />
              </Card>

              {profile ? (
                <View style={{ marginTop: space.md }}>
                  <Card flush>
                    {rows.map((row, i) => {
                      const loading = busyKey === `${rideType}:${row.kind}`;
                      const pill = PERMIT_STATE_PILL[row.state];
                      return (
                        <ListRow
                          key={row.kind}
                          icon={row.state === "approved" ? "checkmark-circle" : PERMIT_ICON[row.kind]}
                          iconTone="coral"
                          label={row.label}
                          detail={permitDetail(row)}
                          divider={i < rows.length - 1}
                          disabled={busy}
                          onPress={() => void onRow(rideType, row)}
                          right={
                            loading ? (
                              <ActivityIndicator color={color.blue} />
                            ) : (
                              <StatusPill
                                tone={pill.tone}
                                icon={row.state === "missing" ? "camera" : undefined}
                                label={pill.label}
                              />
                            )
                          }
                        />
                      );
                    })}
                  </Card>
                </View>
              ) : null}
            </Section>
          );
        })
      )}

      <ApplySheet
        key={applying ?? "closed"}
        rideType={applying}
        profile={applyingProfile}
        zones={zones}
        hasPermits={applying != null && permits.some((p) => p.rideType === applying)}
        onClose={() => setApplying(null)}
        onApplied={() => {
          setApplying(null);
          void refresh();
        }}
      />

      {open ? (
        <PermitSheet
          key={`${open.rideType}:${open.row.kind}`}
          row={open.row}
          today={today}
          busy={busy}
          error={sheetError}
          onClose={() => setOpen(null)}
          onTakePhoto={(expiresOn) =>
            void takePhoto(open.rideType, open.row, expiresOn).then((ok) => {
              if (ok) setOpen(null);
            })
          }
        />
      ) : null}
    </AppScreen>
  );
}
