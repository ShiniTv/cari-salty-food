import { businessName } from "../../lib/installation";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { resolveMediaSrc } from "../../lib/img";
import { CariIcon, type CariIconName } from "../ui/CariIcon";

/* ---- Shared design tokens (Apple-like, sharp corners) ---- */

export const fieldFocusClass =
  "focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
export const inputClass =
  `w-full rounded-none border border-white/15 bg-[var(--color-bg)]/40 px-3 py-2 text-base text-white placeholder:text-white/45 transition [appearance:none] focus:border-[var(--color-orange)]/60 focus:bg-[var(--color-bg)]/55 ${fieldFocusClass} sm:text-[13px]`;
export const labelClass = "text-[12px] font-medium uppercase tracking-[0.12em] text-[var(--color-muted)]";

export function ScriptLogo({ size = "text-3xl" }: { size?: string }) {
  return (
    <span
      className={`font-display ${size} uppercase leading-none text-[var(--color-orange)]`}
      aria-label={businessName("Cari Salty Food")}
    >
      {businessName("cari")}
    </span>
  );
}

export function Card({
  className = "",
  children,
  id,
  style,
}: {
  className?: string;
  children: React.ReactNode;
  id?: string;
  style?: CSSProperties;
}) {
  return (
    <div id={id} style={style} className={`border border-white/10 bg-[var(--color-panel)] ${className}`}>
      {children}
    </div>
  );
}

export function PillButton({
  onClick,
  className = "",
  children,
}: {
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center justify-center transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${className}`}
    >
      {children}
    </button>
  );
}

/* ---- iOS-style switch (kept rounded: functional control, not a shortcut pill) ---- */
export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onChange}
      className={`relative inline-flex h-6 w-10 shrink-0 items-center transition-colors duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
        checked ? "bg-emerald-500" : "bg-white/15"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 bg-white transition-transform duration-[var(--duration-fast)] ${
          checked ? "translate-x-5" : "translate-x-1"
        }`}
      />
    </button>
  );
}

/* ---- System icons via morphicons + Lucide ---- */
export type IconName = Extract<
  CariIconName,
  | "plus"
  | "minus"
  | "clock"
  | "trash"
  | "star"
  | "camera"
  | "check"
  | "bag"
  | "image"
  | "upload"
  | "search"
  | "x"
  | "edit"
  | "copy"
  | "up"
  | "down"
  | "refresh"
  | "zoom"
  | "menu"
  | "calendar"
  | "info"
>;

function iconSizeFromClass(className: string): number {
  if (className.includes("h-3.5")) return 14;
  if (className.includes("h-4")) return 16;
  if (className.includes("h-5")) return 20;
  return 18;
}

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return <CariIcon name={name} size={iconSizeFromClass(className)} className={className} />;
}

export type IconButtonVariant = "ghost" | "primary" | "danger" | "subtle";

export function IconButton({
  onClick,
  label,
  variant = "ghost",
  className = "",
  children,
  disabled = false,
  size = "md",
}: {
  onClick: () => void;
  label: string;
  variant?: IconButtonVariant;
  className?: string;
  children: React.ReactNode;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const variants: Record<IconButtonVariant, string> = {
    ghost:
      "border border-white/12 bg-white/[0.03] text-white/55 hover:border-white/30 hover:bg-white/10 hover:text-white",
    subtle: "text-white/45 hover:text-white",
    primary:
      "border border-transparent bg-[var(--color-orange)] text-black shadow-[var(--shadow-cta)] hover:bg-[var(--color-orange-soft)]",
    danger:
      "border border-white/12 bg-white/[0.03] text-red-300/70 hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300",
  };
  const sizes = {
    sm: "h-10 w-10 sm:h-8 sm:w-8",
    md: "h-11 w-11 sm:h-10 sm:w-10",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={`inline-flex shrink-0 items-center justify-center transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-40 ${sizes[size]} ${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

/* ---- Photo picker trigger (click the image to change it) ---- */
export function PhotoPicker({
  image,
  alt,
  onChange,
  className = "",
}: {
  image?: string;
  alt: string;
  onChange: (f: File) => void;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const resolved = resolveMediaSrc(image);
  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      className={`group relative block shrink-0 overflow-hidden border border-white/10 bg-[var(--color-tile)] transition hover:border-[var(--color-orange)]/50 ${className}`}
      aria-label={`Cambiar foto de ${alt}`}
    >
      {resolved ? (
        <img src={resolved} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-white/25">
          <Icon name="image" />
        </span>
      )}
      <span className="absolute inset-0 flex items-center justify-center bg-[var(--color-bg)]/55 opacity-0 backdrop-blur-[2px] transition-opacity duration-[var(--duration-fast)] group-hover:opacity-100">
        <span className="flex h-9 w-9 items-center justify-center bg-white/15 text-white backdrop-blur-sm">
          <Icon name="camera" className="h-4 w-4" />
        </span>
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onChange(f);
          e.currentTarget.value = "";
        }}
      />
    </button>
  );
}

/* ---- Badge (sharp, tiny) ---- */
export function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "orange" | "green" | "red" | "blue";
}) {
  const tones: Record<string, string> = {
    neutral: "bg-white/10 text-white/75",
    orange: "bg-[var(--color-orange)]/15 text-[var(--color-orange)]",
    green: "bg-emerald-500/15 text-emerald-300",
    red: "bg-red-500/15 text-red-300",
    blue: "bg-sky-500/15 text-sky-300",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/* ---- Small inline spinner ---- */
export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/15 border-t-[var(--color-orange)] ${className}`}
      aria-hidden="true"
    />
  );
}

/* ---- Empty state (icon + copy + optional CTA) ---- */
export function EmptyState({
  icon = "info",
  title,
  description,
  action,
  className = "",
}: {
  icon?: IconName;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center border border-dashed border-white/15 bg-[var(--color-tile)]/40 px-6 py-10 text-center ${className}`}>
      <span className="flex h-12 w-12 items-center justify-center bg-white/[0.06] text-[var(--color-orange)]">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <p className="mt-4 font-semibold text-white">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm leading-relaxed text-white/65">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ---- Segmented control (desktop / mobile preview toggle) ---- */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex border border-white/10 bg-[var(--color-bg)]/40">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`min-h-10 px-3.5 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] sm:min-h-8 ${
            value === o.id ? "bg-[var(--color-orange)] text-black" : "text-white/65 hover:text-white"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---- Mobile-first split view: list/form switcher below 1024px, 2-col .staff-split from lg ---- */
export type MobileSplitPane = "list" | "form";

export function MobileSplitView({
  form,
  list,
  listLabel = "Lista",
  formLabel = "+ Nuevo",
  count,
  wide = false,
  className = "",
  pane: controlledPane,
  onPaneChange,
}: {
  form: ReactNode;
  list: ReactNode;
  listLabel?: string;
  formLabel?: string;
  count?: number;
  wide?: boolean;
  className?: string;
  pane?: MobileSplitPane;
  onPaneChange?: (next: MobileSplitPane) => void;
}) {
  const [internalPane, setInternalPane] = useState<MobileSplitPane>("list");
  const active = controlledPane ?? internalPane;
  const setActive = onPaneChange ?? setInternalPane;

  return (
    <div className={`flex min-h-0 flex-1 flex-col overflow-hidden ${className}`}>
      <div
        role="tablist"
        aria-label="Cambiar entre lista y formulario"
        className="grid shrink-0 grid-cols-2 gap-1.5 border-b border-white/10 py-1.5 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={active === "list"}
          onClick={() => setActive("list")}
          className={`flex min-h-11 items-center justify-center gap-1.5 border px-3 text-[13px] font-semibold transition ${
            active === "list"
              ? "border-[var(--color-orange)] bg-[var(--color-orange)] text-black"
              : "border-white/15 bg-white/[0.03] text-white/75 hover:text-white"
          }`}
        >
          <span>{listLabel}</span>
          {count != null && (
            <span
              className={`px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none ${
                active === "list" ? "bg-black/15 text-black" : "bg-white/10 text-white/80"
              }`}
            >
              {count}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={active === "form"}
          onClick={() => setActive("form")}
          className={`flex min-h-11 items-center justify-center gap-1.5 border px-3 text-[13px] font-semibold transition ${
            active === "form"
              ? "border-[var(--color-orange)] bg-[var(--color-orange)] text-black"
              : "border-white/15 bg-white/[0.03] text-white/75 hover:text-white"
          }`}
        >
          <span>{formLabel}</span>
        </button>
      </div>

      <div className={`staff-split ${wide ? "staff-split-wide" : ""}`}>
        <div className={active === "form" ? "contents lg:contents" : "hidden lg:contents"}>{form}</div>
        <div className={active === "list" ? "contents lg:contents" : "hidden lg:contents"}>{list}</div>
      </div>
    </div>
  );
}
