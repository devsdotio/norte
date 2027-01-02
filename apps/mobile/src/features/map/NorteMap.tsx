import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform, TurboModuleRegistry, type StyleProp, type ViewStyle } from "react-native";
import type { Ref } from "react";

import type { MapPadding, MapPin, MapPoint } from "./map-html";
import { chooseMapEngine } from "./native-map";
import { WebViewNorteMap } from "./NorteMapWebView";

export type NorteMapHandle = {
  /** Moves the map (picker: "use my location"). */
  flyTo: (point: MapPoint, zoom?: number) => void;
};

export type NorteMapProps = {
  /** Where the map opens. Read once; later changes are ignored (use `flyTo`). */
  initialCenter: MapPoint;
  initialZoom?: number;
  /** Pan and zoom by touch. Off for read-only previews. */
  interactive?: boolean;
  /** Inside a scrolling screen: two fingers move the map, one finger scrolls the page. Read once. */
  cooperative?: boolean;
  /**
   * Pins by id. A pin whose id stays the same moves in place when its point changes (no reload), so a live rider
   * marker costs nothing extra.
   */
  pins?: MapPin[];
  /** Zoom to show every pin whenever `pins` change. */
  fitPins?: boolean;
  /** Room to keep clear at each edge when fitting pins (overlays on the map). Pass a stable object. */
  fitPadding?: MapPadding;
  /** Edges covered by the screen's own UI: the map centres in the clear part. Read once, like `initialCenter`. */
  viewPadding?: MapPadding;
  /** Map centre after each move (the picker's pin is the centre). */
  onCenterChange?: (center: MapPoint) => void;
  /** A marker was tapped; the argument is the pin id set in `pins`. */
  onPinPress?: (pinId: string) => void;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<NorteMapHandle>;
  accessibilityLabel?: string;
  /**
   * The map is only a backdrop (rider Home): no "Loading map…" cover and no "Map didn't load" panel, which
   * would collide with the screen's own content. A failed map leaves the background and retries on its own.
   */
  quiet?: boolean;
};

/** Set by app.config.ts when the build was made with GOOGLE_MAPS_ANDROID_API_KEY. */
const androidKeyConfigured = Constants.expoConfig?.extra?.googleMapsAndroid === true;

/** Decided once per app start: every map in the app is the same kind. */
const engine = chooseMapEngine({
  os: Platform.OS,
  expoGo: Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
  androidKeyConfigured,
  nativeModule: TurboModuleRegistry.get("RNMapsAirModule") != null,
});

// Loaded only when used: importing react-native-maps throws in a build that does not contain it.
const NativeNorteMap =
  engine === "native" ? (require("./NorteMapNative") as typeof import("./NorteMapNative")).NativeNorteMap : null;

/**
 * The app's map (amended ADR-035): the native map (Google's Maps SDK on Android, Apple Maps on iOS) in a build
 * that can draw it, else OpenFreeMap in a WebView (ADR-025). The web build uses `NorteMap.web.tsx`.
 */
export function NorteMap(props: NorteMapProps) {
  return NativeNorteMap ? <NativeNorteMap {...props} /> : <WebViewNorteMap {...props} />;
}
