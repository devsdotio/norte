import { createElement, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  buildMapHtml,
  parseMapMessage,
  serializeMapCommand,
  type MapCommand,
} from "./map-html";
import { MAP_AUTO_RETRIES, MAP_DRAWN_TIMEOUT_MS, MAP_QUIET_RETRY_MS, MapFallback, MapLoading } from "./MapFallback";
import type { NorteMapProps } from "./NorteMap";
import { PIN_COLORS } from "./pin-colors";

export type { NorteMapHandle, NorteMapProps } from "./NorteMap";

/** The few DOM types used here (this package compiles without the DOM lib). */
type FrameWindow = { postMessage: (message: string, targetOrigin: string) => void };
type IFrame = { contentWindow: FrameWindow | null };
type FrameMessage = { source: unknown; data: unknown };
type HostWindow = {
  addEventListener: (type: "message", listener: (e: FrameMessage) => void) => void;
  removeEventListener: (type: "message", listener: (e: FrameMessage) => void) => void;
};
const host = (globalThis as unknown as { window: HostWindow }).window;

/** Web build of NorteMap: the same page in a sandboxed iframe. */
export function NorteMap(props: NorteMapProps) {
  const { initialCenter, initialZoom, interactive = true, cooperative = false, pins, fitPins = false, fitPadding, quiet = false, style: boxStyle } = props;
  const frame = useRef<IFrame | null>(null);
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

  const html = useMemo(
    () => buildMapHtml({ center: initialCenter, zoom: initialZoom ?? 15, interactive, cooperative, padding: props.viewPadding, colors: PIN_COLORS }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial centre/zoom are read once per mount on purpose
    [interactive],
  );

  const send = (command: MapCommand) =>
    frame.current?.contentWindow?.postMessage(serializeMapCommand(command), "*");

  useImperativeHandle(props.ref, () => ({
    flyTo: (point, zoom) => send({ cmd: "flyTo", lng: point.lng, lat: point.lat, zoom }),
  }));

  useEffect(() => {
    function onMessage(e: FrameMessage) {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = parseMapMessage(e.data);
      if (!m) return;
      if (m.type === "ready") setReady(true);
      else if (m.type === "drawn") setDrawn(true);
      else if (m.type === "error") {
        if (autoRetries.current < MAP_AUTO_RETRIES) {
          autoRetries.current += 1;
          setTimeout(() => {
            // A fresh page: wait for its own "ready" (so pins go to it) and cover it until it draws.
            setReady(false);
            setDrawn(false);
            setReloadKey((k) => k + 1);
          }, 800 * autoRetries.current);
        } else setFailed(true);
      }
      else if (m.type === "center") onCenter.current?.({ lng: m.lng, lat: m.lat });
      else if (m.type === "pin") onPin.current?.(m.id);
    }
    host.addEventListener("message", onMessage);
    return () => host.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (ready) send({ cmd: "setPins", pins: pins ?? [], fit: fitPins, padding: fitPadding });
  }, [ready, pins, fitPins, fitPadding]);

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

  // Lift the cover anyway if "drawn" never comes (slow tiles, or a page that hangs before "ready"),
  // so the cover can't hide the map for good. Counted from each (re)load of the page.
  useEffect(() => {
    if (drawn) return;
    const t = setTimeout(() => setDrawn(true), MAP_DRAWN_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [drawn, reloadKey]);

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
      {createElement("iframe", {
        key: reloadKey,
        ref: frame,
        srcDoc: html,
        title: props.accessibilityLabel ?? "Map",
        // Scripts and the attribution links only; no access to the app page.
        sandbox: "allow-scripts allow-popups allow-popups-to-escape-sandbox",
        // Pinned to the box's edges, not percentage sizes: a percentage height inside a flex box can resolve to the
        // iframe's default 300×150 in some browsers, which drew the map into a corner of the card.
        style: { border: 0, position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "block" },
      })}
      {drawn || quiet ? null : <MapLoading />}
    </View>
  );
}

const styles = StyleSheet.create({ box: { position: "relative", overflow: "hidden" } });
