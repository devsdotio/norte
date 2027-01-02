import { Redirect } from "expo-router";

/** The centre button's place in the tab bar. Its tap opens `ServicesSheet` (see `_layout`), so this only catches links. */
export default function ServicesScreen() {
  return <Redirect href="/" />;
}
