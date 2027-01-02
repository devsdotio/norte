import type { IconName } from "@/components/kit";
import type { PabiliCategory } from "@/lib/errands";

/**
 * Ready-made shopping lists on customer Home, by the time of day. A tap opens the Shop form with the list filled in,
 * so a first order doesn't start from an empty box. Ideas only: no store, price or time is promised.
 */
export type HomeIdea = {
  id: string;
  label: string;
  icon: IconName;
  /** What the order form starts with, one item a line. */
  items: readonly string[];
  category: PabiliCategory;
};

const IDEAS = {
  breakfast: { label: "Breakfast", icon: "cafe-outline", items: ["Pandesal", "Eggs", "Coffee"], category: "grocery" },
  palengke: { label: "Palengke run", icon: "fish-outline", items: ["Fish", "Vegetables", "Rice"], category: "other" },
  lunch: { label: "Lunch", icon: "restaurant-outline", items: ["Ulam", "Rice", "Cold drink"], category: "food" },
  merienda: { label: "Merienda", icon: "fast-food-outline", items: ["Banana cue", "Bread", "Cold drink"], category: "food" },
  dinner: { label: "Dinner", icon: "restaurant-outline", items: ["Ulam", "Rice"], category: "food" },
  snacks: { label: "Snacks", icon: "moon-outline", items: ["Chips", "Instant noodles", "Cold drink"], category: "grocery" },
  essentials: { label: "Home basics", icon: "basket-outline", items: ["Rice", "Eggs", "Cooking oil"], category: "grocery" },
  medicine: { label: "Medicine", icon: "medkit-outline", items: ["Paracetamol", "Vitamin C"], category: "pharmacy" },
  baby: { label: "For the baby", icon: "happy-outline", items: ["Diapers", "Baby wipes"], category: "grocery" },
} as const satisfies Record<string, Omit<HomeIdea, "id">>;

type IdeaId = keyof typeof IDEAS;

/** From this hour (Philippine time) until the next one. */
const TIMES: { from: number; title: string; ideas: IdeaId[] }[] = [
  { from: 5, title: "Skip the morning trip", ideas: ["breakfast", "palengke"] },
  { from: 10, title: "Lunch can come to you", ideas: ["lunch"] },
  { from: 14, title: "Merienda time", ideas: ["merienda"] },
  { from: 17, title: "Dinner without going out", ideas: ["dinner"] },
  { from: 21, title: "Need something tonight?", ideas: ["snacks"] },
];
const ALWAYS: IdeaId[] = ["essentials", "medicine", "baby"];

export function findIdea(id: unknown): HomeIdea | null {
  return typeof id === "string" && Object.hasOwn(IDEAS, id) ? { id, ...IDEAS[id as IdeaId] } : null;
}

/** The row for this moment: what fits the time of day first, then what is needed at any hour. */
export function ideasFor(now: Date): { title: string; ideas: HomeIdea[] } {
  // The Philippines is UTC+8 all year.
  const hour = (now.getUTCHours() + 8) % 24;
  // Before 5 it is still last night.
  const time = TIMES.filter((t) => hour >= t.from).at(-1) ?? TIMES[TIMES.length - 1]!;
  return { title: time.title, ideas: [...time.ideas, ...ALWAYS].map((id) => ({ id, ...IDEAS[id] })) };
}
