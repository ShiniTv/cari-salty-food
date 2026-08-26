/**
 * System icons via morphicons + Lucide data nodes.
 * Prefer this over hand-rolled SVG for React islands and interactive buttons.
 */
import { MorphIcon } from "morphicons/react";
import type { ComponentProps } from "react";
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Camera,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Home,
  Image,
  Info,
  LayoutGrid,
  LogOut,
  MapPin,
  Menu,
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
} as const satisfies Record<string, IconNode>;

export type CariIconName = keyof typeof CARI_ICONS;

type MorphProps = ComponentProps<typeof MorphIcon>;

const DEFAULT_STROKE = 1.7;

export function CariIcon({
  name,
  size = 18,
  strokeWidth = DEFAULT_STROKE,
  spring = "snappy",
  className,
  reducedMotion = "user",
  ...rest
}: {
  name: CariIconName;
  size?: number;
  strokeWidth?: number;
  spring?: MorphProps["spring"];
  className?: string;
  reducedMotion?: MorphProps["reducedMotion"];
} & Omit<MorphProps, "icon" | "from" | "to" | "size" | "strokeWidth" | "spring" | "className" | "reducedMotion">) {
  return (
    <MorphIcon
      icon={CARI_ICONS[name]}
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
