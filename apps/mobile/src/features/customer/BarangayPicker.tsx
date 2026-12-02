import { brandColors, graphiteColors, searchBarangays } from "@norte/shared";
import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { font, Icon } from "@/components/kit";
import { Field } from "@/components/ui";

type BarangayPickerProps = {
  visible: boolean;
  selected: string | null;
  onSelect: (name: string) => void;
  onClose: () => void;
};

/** Full-screen list of Bogo City barangays with a filter, on graphite. */
export function BarangayPicker({ visible, selected, onSelect, onClose }: BarangayPickerProps) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchBarangays(query), [query]);

  function close() {
    setQuery("");
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>
            Your barangay
          </Text>
          <Pressable accessibilityRole="button" onPress={close} hitSlop={8} style={styles.close}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
  },
  title: {
    fontSize: 22,
    fontFamily: font.bold,
    letterSpacing: -0.4,
    color: brandColors.white,
  },
  close: {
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
