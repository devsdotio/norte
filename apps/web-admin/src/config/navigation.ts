import type { LucideIcon } from "lucide-react";
import {
  Bike,
  ClipboardList,
  LayoutDashboard,
  MapPinned,
  Settings,
  ShieldCheck,
  Users,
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
  { href: "/riders", label: "Riders", icon: Users },
  { href: "/kyc", label: "KYC queue", icon: ShieldCheck },
  { href: "/zones", label: "Zones & fares", icon: MapPinned },
  { href: "/settings", label: "Settings", icon: Settings },
];

export const adminPilotTagline = "Bogo City · Phase 1";