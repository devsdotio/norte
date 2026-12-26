import { ErrandStatus, KycStatus, type ExpenseCategory } from "@norte/shared";
import {
  Ban,
  BellRing,
  Bike,
  Car,
  CircleCheck,
  CircleX,
  Clock,
  CornerUpLeft,
  FileCheck,
  Handshake,
  type LucideIcon,
  Map,
  Megaphone,
  MessageCircle,
  Package,
  PackageCheck,
  PencilLine,
  Server,
  Shapes,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserSearch,
  Users,
} from "lucide-react";

/** The icon for a status, used by its pill. One not listed falls back to its tone's icon (`Badge`). */
export const statusIcon: Record<string, LucideIcon | undefined> = {
  [ErrandStatus.Draft]: PencilLine,
  [ErrandStatus.AwaitingRider]: UserSearch,
  [ErrandStatus.AwaitingConfirm]: BellRing,
  [ErrandStatus.Confirmed]: Handshake,
  [ErrandStatus.Purchasing]: ShoppingCart,
  [ErrandStatus.PickingUp]: Package,
  [ErrandStatus.InTransit]: Bike,
  [ErrandStatus.Delivered]: PackageCheck,
  [ErrandStatus.Cancelled]: CircleX,
  [KycStatus.Pending]: Clock,
  [KycStatus.Resubmit]: CornerUpLeft,
  [KycStatus.Approved]: CircleCheck,
  [KycStatus.Rejected]: CircleX,
  [KycStatus.Suspended]: Ban,
};

export const errandKindIcon: Record<string, LucideIcon | undefined> = { pabili: ShoppingBag, padeliver: Package };

/** By vehicle tier. */
export const vehicleIcon: Record<number, LucideIcon | undefined> = { 1: Bike, 2: Bike, 3: Truck, 4: Car };

export const expenseIcon: Record<ExpenseCategory, LucideIcon> = {
  hosting: Server,
  sms: MessageCircle,
  maps: Map,
  marketing: Megaphone,
  salaries: Users,
  permits: FileCheck,
  other: Shapes,
};
