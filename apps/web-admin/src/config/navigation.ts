import type { LucideIcon } from "lucide-react";
import {
  ClipboardList,
  LayoutDashboard,
  MapPinned,
  Settings,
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
  badge?: number;
};

export const adminNav: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/errands", label: "Errands", icon: ClipboardList },
  { href: "/customers", label: "Customers", icon: UserRound },
  { href: "/riders", label: "Riders", icon: Users },
  { href: "/kyc", label: "KYC queue", icon: ShieldCheck },
  { href: "/topups", label: "Top-ups", icon: Wallet },
  { href: "/promos", label: "Promos", icon: Ticket },
  { href: "/zones", label: "Zones & fares", icon: MapPinned },
  { href: "/settings", label: "Settings", icon: Settings },
];

export const adminPilotTagline = "Bogo City · Phase 1";