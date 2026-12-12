import { brandColors, graphiteColors, searchBarangays } from "@norte/shared";
import { useMemo, useState } from "react";
import { FlatList, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { font, Icon } from "@/components/kit";
import { Field } from "@/components/ui";
import { useAppLockStatus } from "@/lib/app-lock-context";

type BarangayPickerProps = {
  visible: boolean;
  selected: string | null;
  onSelect: (name: string) => void;
  onClose: () => void;
};

/**
 * Bogo City barangays with a filter, on graphite. Presented as an iOS page
 * sheet (swipe down to dismiss) with Cancel at the top left, the way a
 * focused pick-one task is shown on iPhone; full screen elsewhere.
 */
export function BarangayPicker({ visible, selected, onSelect, onClose }: BarangayPickerProps) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchBarangays(query), [query]);
  // Native modals sit above the app lock (F1.12): hide them while it shows; they come back on unlock.
  const locked = useAppLockStatus() === "locked";

  function close() {
    setQuery("");
    onClose();
  }

  return (
    <Modal
      visible={visible && !locked}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <SafeAreaView style={styles.root} edges={Platform.OS === "ios" ? ["bottom"] : ["top", "bottom"]}>
        {Platform.OS === "ios" ? <View style={styles.grabber} /> : null}
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={close} hitSlop={8} style={styles.close}>
            <Text style={styles.closeText}>Cancel</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
            Your barangay
          </Text>
          <View style={styles.close} />
        </View>
        <View style={styles.search}>
          <Field
            value={query}
            onChangeText={setQuery}
            placeholder="Search barangays in Bogo City"
            accessibilityLabel="Search barangays"
            autoCorrect={false}
            returnKeyType="search"
          />
        </View>
        <FlatList
          data={results}
          keyExtractor={(b) => b.code}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={styles.empty}>
              No barangay in Bogo City matches that. Norte only delivers in Bogo City for now.
            </Text>
          }
          renderItem={({ item }) => {
            const isSelected = item.name === selected;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected, checked: isSelected }}
                onPress={() => {
                  setQuery("");
                  onSelect(item.name);
                }}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              >
                <View style={styles.rowText}>
                  <Text style={styles.rowName}>{item.name}</Text>
                  {item.poblacion ? <Text style={styles.rowNote}>Poblacion</Text> : null}
                </View>
                {isSelected ? (
                  <Icon name="checkmark" size={22} color={brandColors.sunsetCoral} />
                ) : null}
              </Pressable>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: brandColors.graphiteNavy,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: 2.5,
    marginTop: 6,
    backgroundColor: graphiteColors.border,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  title: {
    flex: 1,
    textAlign: "center",
    fontSize: 17,
    fontFamily: font.semibold,
    letterSpacing: -0.2,
    color: brandColors.white,
  },
  close: {
    minWidth: 64,
    minHeight: 44,
    justifyContent: "center",
  },
  closeText: {
    fontSize: 16,
    fontFamily: font.semibold,
    color: brandColors.sunsetCoral,
  },
  search: {
    paddingHorizontal: 24,
  },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 24,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: graphiteColors.border,
  },
  rowPressed: {
    backgroundColor: graphiteColors.raised,
  },
  rowText: {
    flex: 1,
    paddingVertical: 12,
  },
  rowName: {
    fontFamily: font.regular,
    fontSize: 17,
    color: brandColors.white,
  },
  rowNote: {
    marginTop: 2,
    fontFamily: font.regular,
    fontSize: 14,
    color: graphiteColors.textMuted,
  },
  empty: {
    paddingHorizontal: 24,
    paddingTop: 12,
    fontFamily: font.regular,
    fontSize: 15,
    lineHeight: 22,
    color: graphiteColors.textSubtle,
  },
});
