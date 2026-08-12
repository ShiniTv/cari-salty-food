import { useRef } from "react";

/* ---- Shared design tokens (Apple-like, sharp corners) ---- */

export const inputClass =
  "w-full border border-white/10 bg-black/40 px-4 py-3.5 text-[15px] text-white placeholder:text-white/30 transition focus:border-[var(--color-orange)]/60 focus:bg-black/50 focus:outline-none";
export const labelClass = "text-[12px] font-medium uppercase tracking-[0.12em] text-[var(--color-muted)]";

export function ScriptLogo({ size = "text-3xl" }: { size?: string }) {
  return (
    <span
      className={`font-display ${size} uppercase leading-none text-[var(--color-orange)]`}
      aria-label="Cari Salty Food"
    >
      cari
    </span>
  );
}

export function Card({
  className = "",
  children,
  id,
}: {
  className?: string;
  children: React.ReactNode;
  id?: string;
}) {
  return <div id={id} className={`border border-white/10 bg-[var(--color-panel)] ${className}`}>{children}</div>;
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

/* ---- Single-stroke icon set (Apple/Linear style) ---- */
type IconName =
  | "plus"
  | "trash"
  | "star"
  | "camera"
  | "check"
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
  | "info";

const ICON_PATHS: Record<IconName, React.ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  trash: (
    <>
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </>
  ),
  star: (
    <>
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5z" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8a2 2 0 0 1 2-2h1.2l1.1-1.7A1 1 0 0 1 9.1 4h5.8a1 1 0 0 1 .8.3L16.8 6H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8z" />
      <circle cx="12" cy="13" r="3" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="M4 17l4.5-4.5L12 16l3-3 5 4.5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4M7 9l5-5 5 5" />
      <path d="M5 20h14" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6L6 18" />,
  edit: (
    <>
      <path d="M4 20h16M14 4l6 6-9.5 9.5H5v-5.5L14 4z" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.5-5.8" />
      <path d="M20 3v4h-4" />
    </>
  ),
  zoom: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4M11 8v6M8 11h6" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3.5 11h17" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8v.01" />
    </>
  ),
};

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-[18px] w-[18px] ${className}`}
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  );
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
    sm: "h-8 w-8",
    md: "h-10 w-10",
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
  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      className={`group relative block shrink-0 overflow-hidden border border-white/10 bg-black/40 transition hover:border-[var(--color-orange)]/50 ${className}`}
      aria-label={`Cambiar foto de ${alt}`}
    >
      {image ? (
        <img src={image} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-white/25">
          <Icon name="image" />
        </span>
      )}
      <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 backdrop-blur-[2px] transition-opacity duration-[var(--duration-fast)] group-hover:opacity-100">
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
    neutral: "bg-white/8 text-white/55",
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

/* ---- Empty state (Apple-style: icon + copy + optional CTA) ---- */
export function EmptyState({
  icon = "info",
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-md)] bg-white/[0.06] text-[var(--color-orange)]">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <p className="mt-4 font-semibold text-white">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm leading-relaxed text-white/50">{description}</p>}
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
    <div role="group" aria-label={label} className="inline-flex rounded-[var(--radius-cta)] bg-black/40 p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`min-h-8 rounded-[var(--radius-cta)] px-4 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
            value === o.id ? "bg-[var(--color-orange)] text-black" : "text-white/55 hover:text-white"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
