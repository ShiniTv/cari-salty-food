/**
 * System icons using Lucide data nodes.
 * - `CariIcon`: pure lightweight SVG (zero morphicons state/animation overhead).
 * - `CariMorphIcon`: uses `morphicons/react` only when morphing between two states.
 */
import { createElement, type ComponentProps, type SVGProps } from "react";
import { MorphIcon } from "morphicons/react";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Camera,
  ChartColumn,
  Check,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Home,
  Image,
  Info,
  LayoutGrid,
  LogOut,
  MapPin,
  Menu,
  PanelLeft,
  PanelLeftClose,
  Receipt,
  Store,
  Tag,
  Type,
  Users,
  UtensilsCrossed,
  Wallet,
  MessageCircle,
  Minus,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  Truck,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZoomIn,
  type IconNode,
} from "lucide";

export const CARI_ICONS = {
  bag: ShoppingBag,
  plus: Plus,
  minus: Minus,
  check: Check,
  x: X,
  search: Search,
  menu: Menu,
  grid: LayoutGrid,
  pin: MapPin,
  clock: Clock,
  phone: Phone,
  truck: Truck,
  home: Home,
  star: Star,
  copy: Copy,
  eye: Eye,
  eyeOff: EyeOff,
  sparkle: Sparkles,
  lightning: Zap,
  chat: MessageCircle,
  trash: Trash2,
  edit: Pencil,
  camera: Camera,
  image: Image,
  upload: Upload,
  up: ArrowUp,
  down: ArrowDown,
  refresh: RefreshCw,
  zoom: ZoomIn,
  calendar: Calendar,
  info: Info,
  volume: Volume2,
  volumeOff: VolumeX,
  logout: LogOut,
  users: Users,
  wallet: Wallet,
  chart: ChartColumn,
  utensils: UtensilsCrossed,
  panelLeft: PanelLeft,
  panelLeftClose: PanelLeftClose,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  tag: Tag,
  type: Type,
  receipt: Receipt,
  chef: ChefHat,
  card: CreditCard,
  store: Store,
} as const satisfies Record<string, IconNode>;

export type CariIconName = keyof typeof CARI_ICONS;

type MorphProps = ComponentProps<typeof MorphIcon>;

const DEFAULT_STROKE = 1.7;

export function CariIcon({
  name,
  size = 18,
  strokeWidth = DEFAULT_STROKE,
  className,
  ...rest
}: {
  name: CariIconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "strokeWidth" | "className">) {
  const nodes = CARI_ICONS[name];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      {nodes.map(([tag, attrs], idx) => createElement(tag, { ...attrs, key: idx }))}
    </svg>
  );
}

/** Morph between two named system icons (e.g. menu ↔ close, volume ↔ mute). */
export function CariMorphIcon({
  from,
  to,
  active,
  size = 18,
  strokeWidth = DEFAULT_STROKE,
  spring = "snappy",
  className,
  reducedMotion = "user",
  ...rest
}: {
  from: CariIconName;
  to: CariIconName;
  active: boolean;
  size?: number;
  strokeWidth?: number;
  spring?: MorphProps["spring"];
  className?: string;
  reducedMotion?: MorphProps["reducedMotion"];
} & Omit<MorphProps, "icon" | "from" | "to" | "size" | "strokeWidth" | "spring" | "className" | "reducedMotion">) {
  return (
    <MorphIcon
      icon={active ? CARI_ICONS[to] : CARI_ICONS[from]}
      size={size}
      strokeWidth={strokeWidth}
      spring={spring}
      reducedMotion={reducedMotion}
      className={className}
      aria-hidden
      {...rest}
    />
  );
}
