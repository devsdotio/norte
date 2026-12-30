import type { ArtName } from "./art-scenes";
import { NorteArt } from "./NorteArt";

/** The pigeon beside a blue header's title (AppHeader `right`), on screens with no status or button there. */
export function HeaderPigeon({ name }: { name: ArtName }) {
  // Taller than the title row; the negative margin keeps the header's own height.
  return <NorteArt name={name} size={84} label="" style={{ marginVertical: -12 }} />;
}
