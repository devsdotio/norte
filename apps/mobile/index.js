// App entry. The background location task must be defined before anything else runs: Android can start the JS
// runtime for it without opening a screen, and Expo Router loads screens (and _layout) only when it renders (F5.3).
import "./src/lib/rider-background-location";
import "expo-router/entry";
