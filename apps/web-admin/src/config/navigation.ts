import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ChartColumn,
  ClipboardList,
  FileBadge,
  LayoutDashboard,
  MapPinned,
  Settings,
  Store,
  ShieldCheck,
  Ticket,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Heading this item sits under in the sidebar. */
  group: "Operations" | "Fleet" | "Money" | "Setup";
  badge?: number;
};

export const adminNav: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard, group: "Operations" },
  { href: "/errands", label: "Errands", icon: ClipboardList, group: "Operations" },
  { href: "/customers", label: "Customers", icon: UserRound, group: "Operations" },
  { href: "/riders", label: "Riders", icon: Users, group: "Fleet" },
  { href: "/kyc", label: "KYC queue", icon: ShieldCheck, group: "Fleet" },
  { href: "/ride-permits", label: "Ride permits", icon: FileBadge, group: "Fleet" },
  { href: "/topups", label: "Top-ups", icon: Wallet, group: "Money" },
  { href: "/promos", label: "Promos", icon: Ticket, group: "Money" },
  { href: "/finance", label: "Finance", icon: ChartColumn, group: "Money" },
  { href: "/zones", label: "Zones & fares", icon: MapPinned, group: "Setup" },
  { href: "/stores", label: "Stores", icon: Store, group: "Setup" },
  { href: "/monitoring", label: "Monitoring", icon: Activity, group: "Setup" },
  { href: "/settings", label: "Settings", icon: Settings, group: "Setup" },
];

export const adminPilotTagline = "Bogo City · Phase 1";