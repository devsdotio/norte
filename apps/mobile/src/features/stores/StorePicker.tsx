import { rankStores, storeCategoryLabel } from "@norte/shared";
import { useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { Card, KitButton, ListRow, TextField, color, space, type } from "@/components/kit";
import type { DirectoryStore } from "@/lib/stores";

import { storeLook } from "./categories";
import type { StoreDirectory } from "./use-store-directory";

/** How many matches the search shows at once; typing narrows it. */
const SHOWN = 6;

export function storeDetail(store: DirectoryStore): string {
  const parts = [storeCategoryLabel(store.category)];
  if (store.note) parts.push(store.note);
  if (store.status === "pending") parts.push("Added by you");
  return parts.join(" · ");
}

type StorePickerProps = {
  directory: StoreDirectory;
  picked: DirectoryStore | null;
  onPick: (store: DirectoryStore) => void;
  onClear: () => void;
  /** The store isn't listed: the customer pins and names it themselves. */
  onPinOwn: () => void;
};

/**
 * "Saan bibili?" with a store in mind (F2.7): the customer's recent stores, then a search over the listed ones.
 * Picking one sets the store pin and name; "Not on the list?" falls back to pinning it by hand.
 */
export function StorePicker({ directory, picked, onPick, onClear, onPinOwn }: StorePickerProps) {
  const [query, setQuery] = useState("");
  const ranked = useMemo(
    () => rankStores(directory.stores ?? [], query, directory.recentIds),
    [directory.stores, directory.recentIds, query],
  );

  if (picked) {
    return (
      <Card>
        <View style={{ gap: space.md }}>
          <ListRow
            icon={storeLook(picked.category).icon}
            iconTone="coral"
            label={picked.name}
            detail={storeDetail(picked)}
            divider={false}
          />
          {picked.hours ? <Text style={styles.muted}>{`Usually open ${picked.hours}`}</Text> : null}
          <KitButton variant="outline" icon="swap-horizontal" label="Change store" onPress={onClear} />
        </View>
      </Card>
    );
  }

  const recentSet = new Set(directory.recentIds);
  const shown = ranked.slice(0, SHOWN);
  const showingRecents = query.trim() === "" && shown.some((s) => recentSet.has(s.id));

  return (
    <Card>
      <View style={{ gap: space.sm }}>
        <TextField
          icon="search"
          value={query}
          onChangeText={setQuery}
          placeholder="Search stores in Bogo"
          accessibilityLabel="Search stores"
          autoCorrect={false}
          returnKeyType="search"
        />
        {directory.stores == null ? (
          <View style={styles.loadingRow} accessibilityLiveRegion="polite">
            <ActivityIndicator color={color.blue} />
            <Text style={styles.muted}>Loading stores…</Text>
          </View>
        ) : directory.error ? (
          <View style={{ gap: space.sm }}>
            <Text style={styles.error} accessibilityRole="alert">
              {directory.error}
            </Text>
            <KitButton variant="outline" icon="refresh" label="Try again" onPress={directory.reload} />
          </View>
        ) : shown.length === 0 ? (
          <Text style={styles.muted}>
            {query.trim() ? "No listed store matches that. Pin it yourself below." : "No stores listed yet."}
          </Text>
        ) : (
          <View>
            {showingRecents ? <Text style={styles.heading}>Recent and listed stores</Text> : null}
            {shown.map((store) => (
              <ListRow
                key={store.id}
                icon={storeLook(store.category).icon}
                label={store.name}
                detail={storeDetail(store)}
                right={recentSet.has(store.id) ? <Text style={styles.badge}>Recent</Text> : undefined}
                onPress={() => onPick(store)}
                accessibilityHint="Buy from this store"
              />
            ))}
          </View>
        )}
        <ListRow
          icon="pin-outline"
          label="Not on the list?"
          detail="Pin the store and name it yourself"
          onPress={onPinOwn}
          divider={false}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  muted: {
    ...type.caption,
    color: color.textMuted,
  },
  error: {
    ...type.caption,
    color: color.danger,
  },
  heading: {
    ...type.caption,
    color: color.textMuted,
    marginBottom: space.xs,
  },
  badge: {
    ...type.caption,
    color: color.blue,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
});
