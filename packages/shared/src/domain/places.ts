/**
 * Customer saved places (ADR-023): a barangay plus a landmark, the way
 * Bogo addresses are actually given. GPS points are optional and only
 * kept when the server finds them inside an enabled service zone.
 */

export const PLACE_LABELS = ["home", "work", "other"] as const;
export type PlaceLabel = (typeof PLACE_LABELS)[number];

export const LANDMARK_MIN_CHARS = 5;
export const LANDMARK_MAX_CHARS = 200;

export type Barangay = {
  /** PSGC code. */
  code: string;
  name: string;
  poblacion: boolean;
};

/**
 * Barangays of Bogo City, Cebu (29). Names and PSGC codes as listed on the
 * Bogo, Cebu Wikipedia article (Dec 2026); confirm against the PSA PSGC
 * publication before the pilot. "La Paz" is spelled "Lapaz" in that table.
 */
export const BOGO_BARANGAYS: readonly Barangay[] = [
  { code: "072211002", name: "Anonang Norte", poblacion: false },
  { code: "072211003", name: "Anonang Sur", poblacion: false },
  { code: "072211004", name: "Banban", poblacion: false },
  { code: "072211005", name: "Binabag", poblacion: false },
  { code: "072211006", name: "Bungtod", poblacion: true },
  { code: "072211007", name: "Carbon", poblacion: true },
  { code: "072211008", name: "Cayang", poblacion: false },
  { code: "072211001", name: "Cogon", poblacion: true },
  { code: "072211009", name: "Dakit", poblacion: false },
  { code: "072211010", name: "Don Pedro Rodriguez", poblacion: false },
  { code: "072211011", name: "Gairan", poblacion: false },
  { code: "072211012", name: "Guadalupe", poblacion: false },
  { code: "072211013", name: "La Paz", poblacion: false },
  { code: "072211014", name: "La Purisima Concepcion", poblacion: true },
  { code: "072211015", name: "Libertad", poblacion: false },
  { code: "072211016", name: "Lourdes", poblacion: true },
  { code: "072211017", name: "Malingin", poblacion: false },
  { code: "072211018", name: "Marangog", poblacion: false },
  { code: "072211019", name: "Nailon", poblacion: false },
  { code: "072211020", name: "Odlot", poblacion: false },
  { code: "072211021", name: "Pandan", poblacion: false },
  { code: "072211022", name: "Polambato", poblacion: false },
  { code: "072211023", name: "Sambag", poblacion: true },
  { code: "072211024", name: "San Vicente", poblacion: true },
  { code: "072211025", name: "Santo Niño", poblacion: false },
  { code: "072211026", name: "Santo Rosario", poblacion: true },
  { code: "072211027", name: "Siocon", poblacion: false },
  { code: "072211029", name: "Sudlonon", poblacion: false },
  { code: "072211028", name: "Taytayan", poblacion: false },
];

export function isBogoBarangay(name: string): boolean {
  const key = name.trim().toLowerCase();
  return BOGO_BARANGAYS.some((b) => b.name.toLowerCase() === key);
}

/** Case- and accent-insensitive filter for the barangay picker. */
export function searchBarangays(query: string): readonly Barangay[] {
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase();
  const q = fold(query.trim());
  if (!q) return BOGO_BARANGAYS;
  return BOGO_BARANGAYS.filter((b) => fold(b.name).includes(q));
}

/** Collapse whitespace; returns the cleaned landmark or an error to show. */
export function validateLandmark(raw: string): { landmark?: string; error?: string } {
  const landmark = raw.replace(/\s+/g, " ").trim();
  if (landmark.length < LANDMARK_MIN_CHARS) {
    return { error: "Describe a landmark your rider can spot, like \"blue gate beside the chapel\"." };
  }
  if (landmark.length > LANDMARK_MAX_CHARS) {
    return { error: `Keep the landmark under ${LANDMARK_MAX_CHARS} characters.` };
  }
  return { landmark };
}

/** One line for headers and job cards: "Landmark, Brgy. X". */
export function formatPlace(place: { barangay: string; landmark: string }): string {
  return `${place.landmark}, Brgy. ${place.barangay}`;
}
