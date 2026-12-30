import { brandColors, graphiteColors, logoMark, type AppSide } from "@norte/shared";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  getSplashHandoff,
  registerSplashTarget,
  type Rect,
} from "@/lib/splash-handoff";

import { HeroArtifact, type HeroArtifactKind } from "./hero-artifacts";
import { Icon, type IconName } from "./kit/Icon";
import { LogoMark } from "./kit/logo";
import { useSplashHandoff } from "./splash/useSplashHandoff";
import { useReducedMotion } from "./kit/motion";
import { depth, font, sheen, space } from "./kit/theme";

/**
 * Sign-up steps: on the ordering side a name and the privacy notice (F1.2),
 * then a place (ADR-023); riders go on to registration. Before the side is
 * known (signed out), only Phone and Code.
 */
export function authStepsFor(side: AppSide | null): readonly string[] {
  return side === "customer"
    ? ["Phone", "Code", "Name", "Location"]
    : ["Phone", "Code"];
}

/** Hero wordmark: Figtree ExtraBold; the mark is ~1.3x its cap height (~0.7em). */
const WORDMARK_SIZE = 26;
const WORDMARK_MARK_WIDTH = Math.round(
  WORDMARK_SIZE * 0.7 * 1.3 * logoMark.aspectRatio,
);
/** Gap between the text box bottom and the Figtree baseline at WORDMARK_SIZE. */
const WORDMARK_BASELINE = 7;
/** Figtree's x-height (lowercase letters without ascenders), in em. Measured: 13 px at 26 px. */
const FIGTREE_X_HEIGHT = 0.5;
/**
 * "norte" is all lowercase, so its visual body is the x-height band, not the cap height. Centre the mark on that band:
 * the mark then reaches a little above the "t" and a little below the baseline, evenly, instead of standing on the
 * baseline and towering over the word. Lift above the text box bottom, in px.
 */
const WORDMARK_MARK_LIFT =
  WORDMARK_BASELINE -
  (WORDMARK_MARK_WIDTH / logoMark.aspectRatio - WORDMARK_SIZE * FIGTREE_X_HEIGHT) / 2;

type AuthShellProps = {
  /** Short line under the headline, e.g. what the app does. */
  tag: string;
  /** Hero headline; use "\n" to break lines. */
  headline: string;
  /** Step labels for the tracker (see authStepsFor). Omit to hide the tracker. */
  steps?: readonly string[];
  /** Index into `steps`. */
  step?: number;
  /** Shorter hero, for long forms. */
  compact?: boolean;
  /** The step's real object (Pabili list, SMS, landmark note), drawn in the hero. */
  heroArt?: HeroArtifactKind;
  /**
   * Back button at the top left (iOS: pushed screens go back from the top
   * left), labelled with where it goes, e.g. "Home". Replaces the wordmark.
   */
  heroBack?: { label: string; onPress: () => void };
  title: string;
  subtitle: React.ReactNode;
  children: React.ReactNode;
  /** Small print under the form. */
  footnote?: string;
  /** Icon before the small print. */
  footnoteIcon?: IconName;
  /**
   * The screen's main action, pinned to the bottom (thumb reach) while the
   * form scrolls above it. Sits above the home indicator and the keyboard.
   */
  footer?: React.ReactNode;
  /**
   * Set just before leaving a step after it succeeded: the tracker plays the
   * current step's completion. Never set it on skip.
   */
  completing?: boolean;
  /**
   * How far the person is through the current step's form (0..1), e.g. digits
   * typed / digits needed. Fills the current step's line as they type.
   */
  progress?: number;
  /**
   * A sign-up form (name, place): the page scrolls. Every other step stays still: the hero gives up its drawing, then
   * height, then its headline until the step fits the screen.
   */
  form?: boolean;
};

/** How much the hero has given up so a still step fits. */
const FIT = { full: 0, noArt: 1, compact: 2, small: 3 } as const;

/** Usable height (screen minus system bars) under which a form with a pinned action gets the small hero. */
const SHORT_SCREEN = 740;

/** Pause long enough for the completion animation before navigating. */
export const STEP_COMPLETE_MS = 600;

/*
 * Steps are separate routes, so each one mounts its own shell. When a shell
 * mounts while another is still mounted (push) or right after one unmounted
 * (replace), the person is moving between steps: the hero and sheet must stay
 * put and only the step's content changes, instead of the whole page
 * re-entering like a refresh.
 */
let mountedShells = 0;
let lastShellUnmount = 0;
const CONTINUE_WINDOW_MS = 2500;

/**
 * Auth layout: a clean Electric Blue hero (wordmark, headline, tag) over a
 * Graphite Navy sheet that holds the step tracker, title and form.
 * Content rises in on mount unless the OS asks for reduced motion.
 */
export function AuthShell({
  tag,
  headline,
  steps,
  step = 0,
  compact,
  heroArt,
  heroBack,
  title,
  subtitle,
  children,
  footnote,
  footnoteIcon,
  footer,
  completing,
  progress = 0,
  form = false,
}: AuthShellProps) {
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const keyboardOpen = useKeyboardOpen(reduce);
  const { height: windowHeight } = useWindowDimensions();
  // A pinned action covers the bottom of the form, so on a short screen the hero gives its height to the fields.
  const [fit, setFit] = useState<number>(FIT.full);
  const showsArt = !!heroArt && windowHeight >= 720;
  const viewport = useRef(0);
  const contentHeight = useRef(0);
  const tighten = () => {
    if (form || keyboardOpen || !viewport.current) return;
    if (contentHeight.current <= viewport.current + 1) return;
    setFit((f) => {
      // Skip a step that would change nothing: no new height, so no new measurement to continue from.
      if (f < FIT.noArt && showsArt) return FIT.noArt;
      if (f < FIT.compact && !compact) return FIT.compact;
      return FIT.small;
    });
  };
  const shortHero = compact || fit >= FIT.compact;
  const smallHero =
    keyboardOpen ||
    fit >= FIT.small ||
    (!!footer && !!children && windowHeight - insets.top - insets.bottom < SHORT_SCREEN);
  // Decided once, at mount: arriving from another sign-in step?
  const continuing = useRef(
    mountedShells > 0 || Date.now() - lastShellUnmount < CONTINUE_WINDOW_MS,
  ).current;
  // First screen under the launch splash? Then the splash hands off into this shell: its emblem flies into the
  // header logo, so the entrance waits for the splash to leave and the sheet slides up instead of fading.
  const handoff = useSplashHandoff();
  const fromSplash = useRef(
    !continuing && getSplashHandoff() === "covering",
  ).current;
  const splashGone = handoff !== "covering";
  // The header logo shows once the emblem has landed on it (or straight away without a splash).
  const logoShown = !fromSplash || handoff === "landed" || handoff === "none";
  const markRef = useRef<React.ComponentRef<typeof View>>(null);
  const wordIn = useRef(new Animated.Value(fromSplash ? 0 : 1)).current;
  const heroIn = useRef(new Animated.Value(continuing ? 1 : 0)).current;
  const sheetIn = useRef(new Animated.Value(continuing ? 1 : 0)).current;
  // Only the step's own content (hero text, sheet body) moves between steps.
  const contentIn = useRef(
    new Animated.Value(continuing && !reduce ? 0 : 1),
  ).current;

  useEffect(() => {
    mountedShells += 1;
    return () => {
      mountedShells -= 1;
      lastShellUnmount = Date.now();
    };
  }, []);

  useEffect(() => {
    if (!continuing) return;
    if (reduce) {
      contentIn.setValue(1);
      return;
    }
    Animated.spring(contentIn, {
      toValue: 1,
      useNativeDriver: true,
      stiffness: 260,
      damping: 24,
      mass: 1,
    }).start();
  }, [continuing, reduce, contentIn]);

  // Tell the splash where the header logo is, so its emblem can fly into it.
  useEffect(() => {
    if (!fromSplash) return;
    return registerSplashTarget(
      () =>
        new Promise<Rect | null>((resolve) => {
          const node = markRef.current;
          if (!node) return resolve(null);
          node.measureInWindow((x, y, width, height) =>
            resolve({ x, y, width, height }),
          );
        }),
    );
  }, [fromSplash]);

  // "norte" slides out from behind the logo as the emblem lands on it.
  useEffect(() => {
    if (!fromSplash || !logoShown) return;
    Animated.timing(wordIn, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [fromSplash, logoShown, wordIn]);

  useEffect(() => {
    if (continuing) return;
    // Under the splash, hold the entrance until it starts to leave, then play it in step with the flight.
    if (fromSplash && !splashGone) return;
    let cancelled = false;

    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) {
        heroIn.setValue(1);
        sheetIn.setValue(1);
        return;
      }
      // Springs: the hero settles, then the sheet rises with a soft overshoot.
      Animated.stagger(110, [
        Animated.spring(heroIn, {
          toValue: 1,
          useNativeDriver: true,
          stiffness: 170,
          damping: 22,
          mass: 1,
        }),
        Animated.spring(sheetIn, {
          toValue: 1,
          useNativeDriver: true,
          stiffness: 150,
          // After the splash the sheet travels the whole screen height, so any overshoot would lift it off the
          // bottom edge: land it without one (damping ratio just over 1).
          damping: fromSplash ? 26 : 17,
          mass: 1,
        }),
      ]).start();
    });

    return () => {
      cancelled = true;
    };
  }, [continuing, fromSplash, splashGone, heroIn, sheetIn]);

  // Hero content shows when both the first-visit entrance and the step-change
  // fade are done; multiplying keeps either animation from overriding the other.
  const heroContentIn = useRef(
    Animated.multiply(heroIn, contentIn) as unknown as Animated.Value,
  ).current;

  const rise = (v: Animated.Value, distance: number) => ({
    opacity: v.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 1],
      extrapolate: "clamp",
    }),
    transform: [
      {
        translateY: v.interpolate({
          inputRange: [0, 1],
          outputRange: [distance, 0],
        }),
      },
    ],
  });

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        bounces={false}
        overScrollMode="never"
        onLayout={(e) => {
          const height = e.nativeEvent.layout.height;
          // More room again (keyboard closed, phone turned): start over from the full hero.
          if (height > viewport.current + 1) setFit(FIT.full);
          viewport.current = height;
          tighten();
        }}
        onContentSizeChange={(_w, height) => {
          contentHeight.current = height;
          tighten();
        }}
      >
        <View
          style={[
            styles.hero,
            shortHero && styles.heroCompact,
            smallHero && styles.heroKeyboard,
            {
              paddingTop: insets.top + (smallHero ? 12 : 20),
              minHeight: insets.top + (smallHero ? 72 : shortHero ? 236 : 300),
            },
          ]}
        >
          {/* After the splash the row stays put: the emblem lands on the logo, so it must not move. */}
          <Animated.View
            style={[styles.topRow, !fromSplash && rise(heroIn, 8)]}
          >
            {heroBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Back to ${heroBack.label}`}
                onPress={heroBack.onPress}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.heroBack,
                  pressed && styles.heroBackPressed,
                ]}
              >
                <Icon name="chevron-back" size={22} color={brandColors.white} />
                <Text style={styles.heroBackText} maxFontSizeMultiplier={1.4}>
                  {heroBack.label}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.wordmarkRow}>
                <View
                  ref={markRef}
                  collapsable={false}
                  style={[styles.wordmarkMark, !logoShown && styles.hidden]}
                >
                  <LogoMark
                    variant="onBlue"
                    size={WORDMARK_MARK_WIDTH}
                    decorative
                  />
                </View>
                <Animated.View
                  style={[
                    styles.wordmarkRow,
                    {
                      opacity: wordIn,
                      transform: [
                        {
                          translateX: wordIn.interpolate({
                            inputRange: [0, 1],
                            outputRange: [-10, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Text
                    style={styles.wordmark}
                    accessibilityRole="header"
                    maxFontSizeMultiplier={1.2}
                  >
                    norte
                  </Text>
                  <View style={styles.wordmarkDot} />
                </Animated.View>
              </View>
            )}
          </Animated.View>
          {/* The step's object sits in the hero's free space; dropped on short screens. */}
          {heroArt && showsArt && fit < FIT.noArt && !smallHero ? (
            <Animated.View
              style={[styles.heroArtifact, rise(heroContentIn, 12)]}
            >
              <HeroArtifact kind={heroArt} />
            </Animated.View>
          ) : null}
          {/* With the keyboard up or on a short form, the hero keeps only its top row so the form stays in view. */}
          {smallHero ? null : (
            <Animated.View style={[styles.heroBody, rise(heroContentIn, 14)]}>
              <View style={styles.heroText}>
                <Text
                  style={styles.headline}
                  maxFontSizeMultiplier={1.3}
                  accessibilityRole="header"
                >
                  {headline}
                </Text>
                <Text style={styles.tag} maxFontSizeMultiplier={1.6}>
                  {tag}
                </Text>
              </View>
            </Animated.View>
          )}
        </View>

        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: footer ? 20 : insets.bottom + 28 },
            // After the splash the sheet slides up from the bottom edge (no fade); otherwise it rises in.
            fromSplash
              ? {
                  transform: [
                    {
                      translateY: sheetIn.interpolate({
                        inputRange: [0, 1],
                        outputRange: [windowHeight, 0],
                      }),
                    },
                  ],
                }
              : rise(sheetIn, 40),
          ]}
        >
          {steps ? (
            <StepTracker
              steps={steps}
              step={step}
              completing={!!completing}
              progress={progress}
              reduce={reduce}
            />
          ) : null}
          <Animated.View style={rise(contentIn, 10)}>
            <Text
              accessibilityRole="header"
              style={styles.title}
              maxFontSizeMultiplier={1.6}
            >
              {title}
            </Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
            {children}
            {footnote ? (
              <View style={styles.footnoteRow}>
                {footnoteIcon ? (
                  <Icon
                    name={footnoteIcon}
                    size={16}
                    color={graphiteColors.textMuted}
                  />
                ) : null}
                <Text style={styles.footnote}>{footnote}</Text>
              </View>
            ) : null}
          </Animated.View>
        </Animated.View>
      </ScrollView>
      {footer ? (
        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 12) + 8 },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

/**
 * True while the software keyboard is up. On a change the layout eases to its
 * new shape over the keyboard's own duration (instant with Reduce Motion).
 */
function useKeyboardOpen(reduce: boolean): boolean {
  const [open, setOpen] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const ease = (duration?: number) => {
      // iOS only: Android reports the keyboard after it is already up, so a
      // layout animation there runs late and re-lays the whole screen per frame.
      if (reduce || !ios) return;
      // Spring the hero's collapse/expand alongside the keyboard.
      LayoutAnimation.configureNext({
        duration: duration && duration > 0 ? duration + 120 : 380,
        update: { type: LayoutAnimation.Types.spring, springDamping: 0.82 },
        create: {
          type: LayoutAnimation.Types.easeInEaseOut,
          property: LayoutAnimation.Properties.opacity,
        },
        delete: {
          type: LayoutAnimation.Types.easeInEaseOut,
          property: LayoutAnimation.Properties.opacity,
        },
      });
    };
    const show = Keyboard.addListener(
      ios ? "keyboardWillShow" : "keyboardDidShow",
      (e) => {
        ease(e.duration);
        setOpen(true);
      },
    );
    const hide = Keyboard.addListener(
      ios ? "keyboardWillHide" : "keyboardDidHide",
      (e) => {
        ease(e.duration);
        setOpen(false);
      },
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, [reduce]);
  return open;
}

/**
 * Typing can fill the current step's line most of the way, never all of it:
 * only a real success (`completing`) fills it to the end and checks the node.
 */
const TYPING_MAX = 0.92;

type SegmentState = "done" | "current" | "completing" | "upcoming";

/**
 * Stepper: each step is a numbered node sitting on the line, followed by the
 * line to the next step. The current step's line fills orange as the person
 * fills in the form; finishing a step springs its line full and turns its
 * node into a check. A step is never shown complete before it really is.
 */
function StepTracker({
  steps,
  step,
  completing,
  progress,
  reduce,
}: {
  steps: readonly string[];
  step: number;
  completing: boolean;
  progress: number;
  reduce: boolean;
}) {
  const pct = Math.round(Math.min(Math.max(progress, 0), 1) * 100);
  const label = `Step ${step + 1} of ${steps.length}: ${steps[step]}${
    completing ? ", done" : pct > 0 ? `, ${pct}% filled in` : ""
  }`;
  return (
    <View style={styles.tracker} accessible accessibilityLabel={label}>
      {steps.map((name, i) => {
        // Finished steps arrive already complete: their completion played on the
        // screen being left, and replaying it here made the bar flicker.
        const state: SegmentState =
          i < step
            ? "done"
            : i === step
              ? completing
                ? "completing"
                : "current"
              : "upcoming";
        return (
          <Segment
            key={name}
            index={i}
            name={name}
            state={state}
            progress={i === step ? progress : 0}
            reduce={reduce}
          />
        );
      })}
    </View>
  );
}

function Segment({
  index,
  name,
  state,
  progress,
  reduce,
}: {
  index: number;
  name: string;
  state: SegmentState;
  progress: number;
  reduce: boolean;
}) {
  const complete = state === "done" || state === "completing";
  const typed = Math.min(Math.max(progress, 0), 1) * TYPING_MAX;
  // fill: 0..1 width of the line; check: 0..1 pop of the node's check; ring: current node pulse.
  const fill = useRef(new Animated.Value(state === "done" ? 1 : 0)).current;
  const check = useRef(new Animated.Value(state === "done" ? 1 : 0)).current;

  // Completion: the line springs to the end and the node pops into a check.
  useEffect(() => {
    if (state !== "completing") return undefined;
    if (reduce) {
      fill.setValue(1);
      check.setValue(1);
      return undefined;
    }
    const anim = Animated.sequence([
      Animated.stagger(140, [
        Animated.spring(fill, {
          toValue: 1,
          useNativeDriver: true,
          stiffness: 240,
          damping: 20,
          mass: 1,
        }),
        Animated.spring(check, {
          toValue: 1,
          useNativeDriver: true,
          stiffness: 340,
          damping: 13,
          mass: 0.8,
        }),
      ]),
    ]);
    anim.start();
    return () => anim.stop();
  }, [state, reduce, fill, check]);

  // Current step: the line follows what has been typed, with a spring.
  useEffect(() => {
    if (state !== "current") return undefined;
    if (reduce) {
      fill.setValue(typed);
      return undefined;
    }
    const anim = Animated.spring(fill, {
      toValue: typed,
      useNativeDriver: true,
      stiffness: 200,
      damping: 18,
      mass: 1,
    });
    anim.start();
    return () => anim.stop();
  }, [state, typed, reduce, fill]);

  const current = state === "current";
  const active = current || state === "completing";
  return (
    <View style={styles.segment}>
      <View style={styles.segmentRow}>
        <View
          style={[
            styles.node,
            active && styles.nodeCurrent,
            complete && styles.nodeDoneBase,
          ]}
        >
          {complete ? (
            <Animated.View
              style={[
                styles.nodeCheck,
                {
                  opacity: check,
                  transform: [
                    {
                      scale: check.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.3, 1],
                      }),
                    },
                  ],
                },
              ]}
            >
              <Icon
                name="checkmark"
                size={14}
                color={brandColors.graphiteNavy}
              />
            </Animated.View>
          ) : null}
          <Text
            style={[
              styles.nodeNumber,
              active && styles.nodeNumberCurrent,
              complete && styles.nodeNumberHidden,
            ]}
            maxFontSizeMultiplier={1.2}
          >
            {index + 1}
          </Text>
        </View>
        <View style={styles.line}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.lineFill,
              { transformOrigin: "left", transform: [{ scaleX: fill }] },
            ]}
          />
        </View>
      </View>
      <Text
        style={[styles.trackerLabel, active && styles.trackerLabelOn]}
        maxFontSizeMultiplier={1.4}
        numberOfLines={1}
      >
        {name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: brandColors.graphiteNavy,
  },
  scroll: {
    flexGrow: 1,
    backgroundColor: brandColors.electricBlue,
  },
  // The hero takes whatever height the sheet doesn't need, so the sheet hugs
  // its content at the bottom instead of leaving an empty band below it.
  hero: {
    flexGrow: 1,
    justifyContent: "space-between",
    backgroundColor: brandColors.electricBlue,
    paddingHorizontal: 24,
    paddingBottom: 60,
    overflow: "hidden",
  },
  heroCompact: {
    paddingBottom: 52,
  },
  heroKeyboard: {
    paddingBottom: 44,
  },
  // In flow (not absolute) so a long headline grows the hero instead of covering the wordmark.
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  wordmarkRow: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  heroBack: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    marginLeft: -8,
    paddingRight: 12,
  },
  heroBackPressed: {
    opacity: 0.6,
  },
  heroBackText: {
    fontFamily: font.regular,
    fontSize: 17,
    color: brandColors.white,
  },
  heroBody: {
    marginTop: 28,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 16,
  },
  heroText: {
    flex: 1,
  },
  heroArtifact: {
    alignSelf: "flex-end",
    marginTop: 20,
    marginRight: 4,
  },
  hidden: {
    opacity: 0,
  },
  wordmarkMark: {
    marginRight: space.sm,
    // Centred on the lowercase letters (see WORDMARK_MARK_LIFT); the coral dot stays on the baseline.
    marginBottom: WORDMARK_MARK_LIFT,
  },
  wordmark: {
    fontSize: WORDMARK_SIZE,
    fontFamily: font.extrabold,
    letterSpacing: -1,
    color: brandColors.white,
  },
  wordmarkDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: brandColors.sunsetCoral,
    marginLeft: 4,
    marginBottom: WORDMARK_BASELINE,
  },
  tag: {
    marginTop: 12,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: font.medium,
    // White, not Lavender Mist: lavender on Electric Blue is ~3.6:1, under AA.
    color: brandColors.white,
  },
  headline: {
    fontSize: 38,
    lineHeight: 42,
    fontFamily: font.extrabold,
    letterSpacing: -1.2,
    color: brandColors.white,
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 4,
    backgroundColor: brandColors.graphiteNavy,
    // Lit top lip so the form reads as scrolling underneath the bar.
    boxShadow:
      "inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 -14px 20px -14px rgba(0, 0, 0, 0.55)",
  },
  sheet: {
    marginTop: -32,
    paddingHorizontal: 24,
    paddingTop: 28,
    backgroundColor: brandColors.graphiteNavy,
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    // Lit rounded lip along the top edge; almost no shadow.
    boxShadow:
      "inset 0 1px 0 rgba(255, 255, 255, 0.1), inset 0 18px 26px -20px rgba(255, 255, 255, 0.1), 0 -4px 12px -10px rgba(18, 20, 31, 0.2)",
    backgroundImage: sheen.dark,
  },
  tracker: {
    flexDirection: "row",
    marginBottom: 24,
  },
  segment: {
    flex: 1,
    minWidth: 0,
  },
  segmentRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  // The numbered node sits on the line.
  node: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: graphiteColors.raised,
    borderWidth: 1.5,
    borderColor: graphiteColors.border,
    boxShadow: "inset 0 1px 2px rgba(0, 0, 0, 0.45)",
  },
  nodeCurrent: {
    borderColor: brandColors.sunsetCoral,
  },
  nodeDoneBase: {
    borderColor: brandColors.sunsetCoral,
  },
  nodeCheck: {
    position: "absolute",
    top: -1.5,
    left: -1.5,
    right: -1.5,
    bottom: -1.5,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brandColors.sunsetCoral,
    backgroundImage: sheen.coral,
    boxShadow: depth.coralGlow,
  },
  nodeNumber: {
    fontSize: 12,
    fontFamily: font.bold,
    color: graphiteColors.textMuted,
  },
  nodeNumberCurrent: {
    color: brandColors.white,
  },
  nodeNumberHidden: {
    opacity: 0,
  },
  // The line from this node to the next; recessed like the fields.
  line: {
    flex: 1,
    height: 5,
    marginHorizontal: 6,
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: graphiteColors.raised,
    boxShadow: "inset 0 1px 2px rgba(0, 0, 0, 0.45)",
  },
  lineFill: {
    borderRadius: 3,
    backgroundColor: brandColors.sunsetCoral,
    backgroundImage: sheen.coral,
  },
  trackerLabel: {
    marginTop: 8,
    fontSize: 13,
    fontFamily: font.semibold,
    color: graphiteColors.textMuted,
  },
  trackerLabelOn: {
    color: brandColors.white,
  },
  title: {
    fontSize: 28,
    fontFamily: font.bold,
    letterSpacing: -0.5,
    color: brandColors.white,
    marginBottom: 8,
  },
  subtitle: {
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: graphiteColors.textSubtle,
    marginBottom: 24,
  },
  footnoteRow: {
    marginTop: 20,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  footnote: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: graphiteColors.textMuted,
  },
});
