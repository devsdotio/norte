/**
 * Sample store directory for the mock-up (F2.7 "optional store directory":
 * suggested stores, no menu integration). Store names are fictional. Prices
 * are approximate; the rider buys at the store's price and the customer pays
 * the receipt total at the door.
 *
 * Prototype builds only: in a live build `storesFor` and `findStore` give nothing,
 * so nobody is shown a store, rating or price that doesn't exist.
 */
import type { IconName } from "@/components/kit";
import type { PabiliCategory } from "@/lib/errands";
import { PROTOTYPE_MODE } from "../../prototype/mode";

export type StorePick = {
  id: string;
  name: string;
  /** Approximate price in pesos; the receipt is what's paid. */
  approxPhp: number;
  unit?: string;
  icon: IconName;
  section: string;
};

export type Store = {
  id: string;
  name: string;
  category: PabiliCategory;
  area: string;
  rating: number;
  etaMin: [number, number];
  tagline: string;
  icon: IconName;
  /** Banner tint: "coral" | "blue" | "graphite". */
  tone: "coral" | "blue" | "graphite";
  picks: StorePick[];
};

export const STORE_CATEGORIES: { value: PabiliCategory | "palengke"; label: string; icon: IconName }[] = [
  { value: "food", label: "Food", icon: "fast-food-outline" },
  { value: "grocery", label: "Grocery", icon: "basket-outline" },
  { value: "pharmacy", label: "Pharmacy", icon: "medkit-outline" },
  { value: "palengke", label: "Palengke", icon: "fish-outline" },
  { value: "other", label: "Other", icon: "pricetag-outline" },
];

export const STORES: Store[] = [
  {
    id: "bogo-fresh-mart",
    name: "Bogo Fresh Mart",
    category: "grocery",
    area: "Poblacion",
    rating: 4.8,
    etaMin: [20, 35],
    tagline: "Rice, canned goods & household basics",
    icon: "basket",
    tone: "coral",
    picks: [
      { id: "rice-5", name: "Dinorado rice", unit: "5 kg", approxPhp: 320, icon: "nutrition-outline", section: "Pantry" },
      { id: "eggs", name: "Eggs", unit: "1 dozen", approxPhp: 115, icon: "egg-outline", section: "Pantry" },
      { id: "oil", name: "Cooking oil", unit: "1 L", approxPhp: 95, icon: "water-outline", section: "Pantry" },
      { id: "sardines", name: "Sardines", unit: "3 cans", approxPhp: 72, icon: "fish-outline", section: "Pantry" },
      { id: "coffee", name: "3-in-1 coffee", unit: "10 sachets", approxPhp: 85, icon: "cafe-outline", section: "Drinks" },
      { id: "water", name: "Mineral water", unit: "6 × 500 ml", approxPhp: 90, icon: "water", section: "Drinks" },
      { id: "soap", name: "Laundry soap", unit: "1 kg", approxPhp: 110, icon: "sparkles-outline", section: "Home" },
      { id: "tissue", name: "Bathroom tissue", unit: "4 rolls", approxPhp: 78, icon: "albums-outline", section: "Home" },
    ],
  },
  {
    id: "plaza-pharmacy",
    name: "Plaza Pharmacy",
    category: "pharmacy",
    area: "Near Bogo Plaza",
    rating: 4.9,
    etaMin: [15, 25],
    tagline: "Over-the-counter medicine & personal care",
    icon: "medkit",
    tone: "blue",
    picks: [
      { id: "paracetamol", name: "Paracetamol 500 mg", unit: "10 tabs", approxPhp: 40, icon: "medical-outline", section: "Medicine" },
      { id: "vitc", name: "Vitamin C", unit: "30 tabs", approxPhp: 180, icon: "medkit-outline", section: "Medicine" },
      { id: "ors", name: "Oral rehydration salts", unit: "5 sachets", approxPhp: 60, icon: "water-outline", section: "Medicine" },
      { id: "alcohol", name: "Isopropyl alcohol", unit: "500 ml", approxPhp: 75, icon: "flask-outline", section: "Care" },
      { id: "bandage", name: "Adhesive bandages", unit: "20 pcs", approxPhp: 55, icon: "bandage-outline", section: "Care" },
      { id: "diapers", name: "Baby diapers", unit: "Medium, 24 pcs", approxPhp: 420, icon: "happy-outline", section: "Baby" },
    ],
  },
  {
    id: "lola-lechon",
    name: "Lola Nena's Lechon House",
    category: "food",
    area: "Brgy. Cogon",
    rating: 4.7,
    etaMin: [25, 40],
    tagline: "Lechon manok, liempo & rice meals",
    icon: "restaurant",
    tone: "graphite",
    picks: [
      { id: "manok", name: "Lechon manok", unit: "whole", approxPhp: 280, icon: "flame-outline", section: "Roasts" },
      { id: "liempo", name: "Liempo", unit: "½ kg", approxPhp: 260, icon: "flame", section: "Roasts" },
      { id: "rice", name: "Plain rice", unit: "4 cups", approxPhp: 60, icon: "nutrition-outline", section: "Sides" },
      { id: "atchara", name: "Atchara", unit: "jar", approxPhp: 45, icon: "leaf-outline", section: "Sides" },
      { id: "softdrinks", name: "Softdrinks", unit: "1.5 L", approxPhp: 85, icon: "beer-outline", section: "Drinks" },
    ],
  },
  {
    id: "cogon-market",
    name: "Cogon Public Market",
    category: "other",
    area: "Brgy. Cogon",
    rating: 4.6,
    etaMin: [30, 45],
    tagline: "Fresh fish, meat & vegetables (palengke)",
    icon: "fish",
    tone: "blue",
    picks: [
      { id: "galunggong", name: "Galunggong", unit: "1 kg", approxPhp: 240, icon: "fish-outline", section: "Fish" },
      { id: "tilapia", name: "Tilapia", unit: "1 kg", approxPhp: 160, icon: "fish", section: "Fish" },
      { id: "pork", name: "Pork kasim", unit: "1 kg", approxPhp: 330, icon: "restaurant-outline", section: "Meat" },
      { id: "kangkong", name: "Kangkong", unit: "3 bundles", approxPhp: 45, icon: "leaf-outline", section: "Veggies" },
      { id: "tomato", name: "Tomatoes", unit: "½ kg", approxPhp: 50, icon: "ellipse-outline", section: "Veggies" },
      { id: "onion", name: "Red onions", unit: "½ kg", approxPhp: 70, icon: "ellipse", section: "Veggies" },
    ],
  },
];

/** Palengke stores are filed as "other" for the errand category. */
export function storesFor(filter: string | null): Store[] {
  if (!PROTOTYPE_MODE) return [];
  if (!filter) return STORES;
  if (filter === "palengke") return STORES.filter((s) => s.id === "cogon-market");
  return STORES.filter((s) => s.category === filter);
}

export function findStore(id: string | undefined): Store | undefined {
  return PROTOTYPE_MODE ? STORES.find((s) => s.id === id) : undefined;
}
