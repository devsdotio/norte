import { router, type Href } from "expo-router";
import { useEffect, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Ellipse, Rect } from "react-native-svg";

import {
  KitButton,
  color,
  font,
  radius,
  space,
  type,
  withAlpha,
} from "@/components/kit";
import { LOOP_NATIVE_DRIVER, useReducedMotion } from "@/components/kit/motion";
import { useAppLockStatus } from "@/lib/app-lock-context";
import { haptics } from "@/lib/haptics";
import {
  claimWelcome,
  fetchMyVouchers,
  takeWelcomeGift,
  welcomeGift,
} from "@/lib/vouchers";

type Gift = NonNullable<ReturnType<typeof welcomeGift>>;

/**
 * F9.1 — the welcome vouchers arrive as a gift (developer, 2026-12-22). Mounted once on the customer tabs: when a
 * claim just gave vouchers (Name step, or the first app open that could), a box drops in; a tap opens it.
 */
export function WelcomeGiftHost() {
  const [gift, setGift] = useState<Gift | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!takeWelcomeGift()) {
        // A welcome missed at sign-up (offline, budget full then) is claimed on a later open.
        await claimWelcome();
        if (!takeWelcomeGift()) return;
      }
      const mine = await fetchMyVouchers();
      const next = welcomeGift(mine.vouchers ?? []);
      if (live && next) setGift(next);
    })();
    return () => {
      live = false;
    };
  }, []);

  return gift ? (
    <WelcomeGift gift={gift} onClose={() => setGift(null)} />
  ) : null;
}

const CONFETTI_COLORS = [
  color.coral,
  color.lavender,
  color.white,
  "#FFC94D",
  color.blue,
];
const CONFETTI = Array.from({ length: 22 }, (_, i) => {
  const angle = (i / 22) * Math.PI * 2 + (i % 3) * 0.2;
  const distance = 120 + (i % 5) * 28;
  return {
    x: Math.cos(angle) * distance,
    // Up first, then gravity pulls the far end down.
    y: Math.sin(angle) * distance - 40 + (i % 4) * 30,
    spin: (i % 2 ? 1 : -1) * (180 + (i % 4) * 120),
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length] ?? color.coral,
    w: i % 3 === 0 ? 12 : 8,
    h: i % 3 === 0 ? 6 : 12,
  };
});

export function WelcomeGift({
  gift,
  onClose,
}: {
  gift: Gift;
  onClose: () => void;
}) {
  const reduced = useReducedMotion();
  const locked = useAppLockStatus() === "locked";
  const [opened, setOpened] = useState(reduced);
  const [scrim] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const [drop] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const [wiggle] = useState(() => new Animated.Value(0));
  const [open] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const [burst] = useState(() => new Animated.Value(0));
  const [card] = useState(() => new Animated.Value(reduced ? 1 : 0));

  // Arrive: the scrim fades, the box drops and settles, then wiggles until it is opened.
  useEffect(() => {
    if (reduced) return;
    const shake = Animated.loop(
      Animated.sequence([
        Animated.delay(900),
        ...[-1, 1, -0.7, 0.7, -0.4, 0].map((to) =>
          Animated.timing(wiggle, {
            toValue: to,
            duration: 70,
            easing: Easing.linear,
            useNativeDriver: LOOP_NATIVE_DRIVER,
          }),
        ),
      ]),
    );
    Animated.sequence([
      Animated.timing(scrim, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.spring(drop, {
        toValue: 1,
        damping: 9,
        stiffness: 140,
        mass: 0.9,
        useNativeDriver: true,
      }),
    ]).start(() => shake.start());
    return () => shake.stop();
  }, [reduced, scrim, drop, wiggle]);

  function onOpen() {
    if (opened) return;
    setOpened(true);
    haptics.success();
    wiggle.stopAnimation();
    wiggle.setValue(0);
    Animated.parallel([
      Animated.timing(open, {
        toValue: 1,
        duration: 520,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(burst, {
        toValue: 1,
        duration: 1300,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(220),
        Animated.spring(card, {
          toValue: 1,
          damping: 11,
          stiffness: 160,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }

  function go(to: Href | null) {
    onClose();
    if (to) router.push(to);
  }

  const boxStyle = {
    opacity: open.interpolate({
      inputRange: [0, 0.6, 1],
      outputRange: [1, 1, 0],
    }),
    transform: [
      {
        translateY: drop.interpolate({
          inputRange: [0, 1],
          outputRange: [-420, 0],
        }),
      },
      {
        scale: open.interpolate({ inputRange: [0, 1], outputRange: [1, 0.85] }),
      },
      {
        rotate: wiggle.interpolate({
          inputRange: [-1, 1],
          outputRange: ["-7deg", "7deg"],
        }),
      },
    ],
  };
  const lidStyle = {
    transform: [
      {
        translateY: open.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -240],
        }),
      },
      {
        translateX: open.interpolate({
          inputRange: [0, 1],
          outputRange: [0, 70],
        }),
      },
      {
        rotate: open.interpolate({
          inputRange: [0, 1],
          outputRange: ["0deg", "38deg"],
        }),
      },
    ],
  };

  return (
    <Modal
      visible={!locked}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => go(null)}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, styles.scrim, { opacity: scrim }]}
      />
      <View style={styles.stage} pointerEvents="box-none">
        <Text style={styles.eyebrow}>
          {opened ? "Welcome to Norte" : "You have a gift"}
        </Text>

        <View style={styles.giftArea}>
          {opened && !reduced
            ? CONFETTI.map((c, i) => (
                <Animated.View
                  key={i}
                  pointerEvents="none"
                  style={[
                    styles.confetti,
                    {
                      width: c.w,
                      height: c.h,
                      backgroundColor: c.color,
                      opacity: burst.interpolate({
                        inputRange: [0, 0.1, 0.75, 1],
                        outputRange: [0, 1, 1, 0],
                      }),
                      transform: [
                        {
                          translateX: burst.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, c.x],
                          }),
                        },
                        {
                          translateY: burst.interpolate({
                            inputRange: [0, 0.5, 1],
                            outputRange: [0, c.y, c.y + 90],
                          }),
                        },
                        {
                          rotate: burst.interpolate({
                            inputRange: [0, 1],
                            outputRange: ["0deg", `${c.spin}deg`],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ))
            : null}

          <Animated.View
            style={boxStyle}
            pointerEvents={opened ? "none" : "auto"}
          >
            <Pressable
              onPress={onOpen}
              accessibilityRole="button"
              accessibilityLabel="Open your welcome gift"
              hitSlop={24}
            >
              <Animated.View style={lidStyle}>
                <Svg width={176} height={64} viewBox="0 0 176 64">
                  <Ellipse cx={66} cy={20} rx={24} ry={15} fill={color.coral} />
                  <Ellipse
                    cx={110}
                    cy={20}
                    rx={24}
                    ry={15}
                    fill={color.coral}
                  />
                  <Ellipse
                    cx={66}
                    cy={20}
                    rx={11}
                    ry={6}
                    fill={withAlpha(color.graphite, 0.18)}
                  />
                  <Ellipse
                    cx={110}
                    cy={20}
                    rx={11}
                    ry={6}
                    fill={withAlpha(color.graphite, 0.18)}
                  />
                  <Rect
                    x={0}
                    y={30}
                    width={176}
                    height={34}
                    rx={8}
                    fill={color.blue}
                  />
                  <Rect
                    x={0}
                    y={54}
                    width={176}
                    height={10}
                    fill={withAlpha(color.graphite, 0.16)}
                  />
                  <Rect
                    x={74}
                    y={30}
                    width={28}
                    height={34}
                    fill={color.coral}
                  />
                  <Rect
                    x={78}
                    y={10}
                    width={20}
                    height={20}
                    rx={6}
                    fill={color.coral}
                  />
                </Svg>
              </Animated.View>
              <Svg
                width={176}
                height={128}
                viewBox="0 0 176 128"
                style={styles.box}
              >
                <Rect
                  x={8}
                  y={0}
                  width={160}
                  height={128}
                  rx={10}
                  fill={color.blue}
                />
                <Rect
                  x={8}
                  y={0}
                  width={160}
                  height={14}
                  fill={withAlpha(color.graphite, 0.2)}
                />
                <Rect x={74} y={0} width={28} height={128} fill={color.coral} />
                <Rect
                  x={8}
                  y={96}
                  width={160}
                  height={32}
                  rx={10}
                  fill={withAlpha(color.graphite, 0.12)}
                />
              </Svg>
            </Pressable>
          </Animated.View>

          <Animated.View
            pointerEvents={opened ? "auto" : "none"}
            style={[
              styles.card,
              {
                opacity: card,
                transform: [
                  {
                    translateY: card.interpolate({
                      inputRange: [0, 1],
                      outputRange: [80, 0],
                    }),
                  },
                  {
                    scale: card.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.5, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <Text style={styles.cardKicker}>Welcome promo</Text>
            <Text style={styles.cardHeadline} accessibilityRole="header">
              {gift.headline}
            </Text>
            <Text style={styles.cardDetail}>{gift.detail}</Text>
            <View style={styles.perforation} />
            <Text style={styles.cardNote}>
              Norte takes it off at checkout. Nothing to type.
            </Text>
          </Animated.View>
        </View>

        {opened ? (
          <View style={styles.actions}>
            <KitButton
              variant="accent"
              label="Start an order"
              onPress={() => go("/request" as Href)}
            />
            <KitButton
              variant="outline"
              label="See my vouchers"
              onPress={() => go("/vouchers" as Href)}
            />
          </View>
        ) : (
          <Text style={styles.hint}>Tap the box to open it</Text>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: withAlpha(color.graphite, 0.88) },
  stage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.xl,
    gap: space.xl,
  },
  eyebrow: {
    ...type.title,
    fontFamily: font.bold,
    color: color.white,
    textAlign: "center",
  },
  giftArea: {
    width: "100%",
    minHeight: 260,
    alignItems: "center",
    justifyContent: "center",
  },
  box: { marginTop: -6 },
  confetti: { position: "absolute", borderRadius: 2 },
  card: {
    position: "absolute",
    width: "100%",
    maxWidth: 340,
    padding: space.xl,
    borderRadius: radius.xl,
    backgroundColor: color.card,
    alignItems: "center",
    gap: space.xs,
  },
  cardKicker: { ...type.label, fontFamily: font.semibold, color: color.blue },
  cardHeadline: {
    ...type.display,
    fontFamily: font.bold,
    color: color.text,
    textAlign: "center",
  },
  cardDetail: { ...type.body, color: color.textMuted, textAlign: "center" },
  perforation: {
    alignSelf: "stretch",
    borderTopWidth: 2,
    borderStyle: "dashed",
    borderColor: color.lavender,
    marginVertical: space.sm,
  },
  cardNote: { ...type.caption, color: color.textMuted, textAlign: "center" },
  actions: { width: "100%", maxWidth: 340, gap: space.sm },
  hint: { ...type.body, color: color.onGraphite, textAlign: "center" },
});
