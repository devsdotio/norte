import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type Ref,
} from "react";
import { Linking, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { WebView } from "react-native-webview";
import type { ShouldStartLoadRequest, WebViewMessageEvent } from "react-native-webview/lib/WebViewTypes";

import {
  buildMapHtml,
  injectableCommand,
  parseMapMessage,
  type MapCommand,
  type MapPadding,
  type MapPin,
  type MapPoint,
} from "./map-html";
import { MAP_AUTO_RETRIES, MAP_DRAWN_TIMEOUT_MS, MAP_QUIET_RETRY_MS, MapFallback, MapLoading } from "./MapFallback";
import { PIN_COLORS } from "./pin-colors";

/**
 * react-native-webview 14's props type (iOS & Android & Windows intersected)
 * collapses to `never` under React Native 0.88's types, so the props used here
 * are typed by hand.
 */
type MapWebViewHandle = { injectJavaScript: (script: string) => void };
type MapWebViewProps = {
  ref?: Ref<MapWebViewHandle>;
  source: { html: string };
  originWhitelist: string[];
  onMessage: (event: WebViewMessageEvent) => void;
  onError: () => void;
  onShouldStartLoadWithRequest: (request: ShouldStartLoadRequest) => boolean;
  javaScriptEnabled: boolean;
  domStorageEnabled: boolean;
  scrollEnabled: boolean;
  bounces: boolean;
  overScrollMode: "never";
  setSupportMultipleWindows: boolean;
  style?: StyleProp<ViewStyle>;
};
const MapWebView = WebView as unknown as ComponentType<MapWebViewProps>;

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

/** OpenFreeMap tiles in a WebView (ADR-025). No API key; works in Expo Go. */
export function NorteMap(props: NorteMapProps) {
  const { initialCenter, initialZoom, interactive = true, cooperative = false, pins, fitPins = false, fitPadding, quiet = false, style: boxStyle } = props;
  const web = useRef<MapWebViewHandle>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // False until the tiles have drawn: a cover hides the half-loaded map.
  const [drawn, setDrawn] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Quiet reloads before showing "Map didn't load": a first load on a weak signal often fails once.
  const autoRetries = useRef(0);
  const onCenter = useRef(props.onCenterChange);
  onCenter.current = props.onCenterChange;
  const onPin = useRef(props.onPinPress);
  onPin.current = props.onPinPress;

  // Built once per mount: a new html string would reload the page.
  const html = useMemo(
    () => buildMapHtml({ center: initialCenter, zoom: initialZoom ?? 15, interactive, cooperative, padding: props.viewPadding, colors: PIN_COLORS }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial centre/zoom are read once per mount on purpose
    [interactive],
  );

  const send = (command: MapCommand) => web.current?.injectJavaScript(injectableCommand(command));

  useImperativeHandle(props.ref, () => ({
    flyTo: (point, zoom) => send({ cmd: "flyTo", lng: point.lng, lat: point.lat, zoom }),
  }));

  useEffect(() => {
    if (ready) send({ cmd: "setPins", pins: pins ?? [], fit: fitPins, padding: fitPadding });
  }, [ready, pins, fitPins, fitPadding]);

  // Lift the cover anyway if "drawn" never comes (slow tiles, or a page that hangs before "ready"),
  // so the cover can't hide the map for good. Counted from each (re)load of the page.
  useEffect(() => {
    if (drawn) return;
    const t = setTimeout(() => setDrawn(true), MAP_DRAWN_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [drawn, reloadKey]);

  // A quiet map never shows the error panel: it keeps retrying in the background.
  useEffect(() => {
    if (!failed || !quiet) return;
    const t = setTimeout(() => {
      autoRetries.current = 0;
      setFailed(false);
      setReady(false);
      setDrawn(false);
      setReloadKey((k) => k + 1);
    }, MAP_QUIET_RETRY_MS);
    return () => clearTimeout(t);
  }, [failed, quiet]);

  function onMessage(event: WebViewMessageEvent) {
    const m = parseMapMessage(event.nativeEvent.data);
    if (!m) return;
    if (m.type === "ready") {
      setFailed(false);
      setReady(true);
    } else if (m.type === "drawn") {
      setDrawn(true);
    } else if (m.type === "error") {
      if (autoRetries.current < MAP_AUTO_RETRIES) {
        autoRetries.current += 1;
        setTimeout(() => {
          // A fresh page: wait for its own "ready" (so pins go to it) and cover it until it draws.
          setReady(false);
          setDrawn(false);
          setReloadKey((k) => k + 1);
        }, 800 * autoRetries.current);
      } else setFailed(true);
    } else if (m.type === "center") {
      onCenter.current?.({ lng: m.lng, lat: m.lat });
    } else if (m.type === "pin") {
      onPin.current?.(m.id);
    }
  }

  if (failed && quiet) return <View style={boxStyle} />;
  if (failed) {
    return (
      <MapFallback
        style={props.style}
        onRetry={() => {
          autoRetries.current = 0;
          setFailed(false);
          setReady(false);
          setDrawn(false);
          setReloadKey((k) => k + 1);
        }}
      />
    );
  }

  return (
    <View style={[styles.box, props.style]} accessibilityLabel={props.accessibilityLabel}>
      <MapWebView
        key={reloadKey}
        ref={web}
        source={{ html }}
        originWhitelist={["*"]}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        onError={() => setFailed(true)}
        // Attribution links (OpenStreetMap, OpenFreeMap) open in the browser, not in the map.
        onShouldStartLoadWithRequest={(req) => {
          if (req.url === "about:blank" || req.url.startsWith("data:")) return true;
          if (req.isTopFrame === false) return true;
          if (/^https:\/\//.test(req.url) && req.navigationType === "click") {
            void Linking.openURL(req.url);
            return false;
          }
          return req.url.startsWith("about:");
        }}
        style={styles.web}
      />
      {drawn || quiet ? null : <MapLoading />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
  web: { flex: 1, backgroundColor: "transparent" },
});
