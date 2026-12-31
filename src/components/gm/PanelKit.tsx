import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { CariIcon } from "../ui/CariIcon";
import { MenuSelect } from "./MenuSelect";
import { fieldLabel, formatValue, isRecord, isUuid, namedId, type ValueContext } from "./panelLabels";
import { Card, Toggle } from "./ui";

/* Shared compact controls that follow the established GM panels. */

const focus =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
const btn = `inline-flex min-h-11 items-center justify-center gap-1.5 px-3.5 text-center text-[12px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 ${focus}`;

export const primaryBtn = `${btn} bg-[var(--color-orange)] text-black hover:bg-[var(--color-orange-soft)]`;
export const secondaryBtn = `${btn} border border-white/15 bg-white/[0.03] text-white/85 hover:border-white/30 hover:bg-white/[0.06] hover:text-white`;
export const dangerBtn = `${btn} border border-red-400/40 bg-red-500/10 text-red-200 hover:bg-red-500/20`;
export const textBtn = `inline-flex min-h-10 items-center justify-center gap-1.5 px-2 text-[12px] font-medium text-white/65 transition hover:text-white disabled:opacity-40 sm:min-h-8 ${focus}`;

/** Matches the height of `menuSelectFieldClass`. */
export const panelField =
  "h-11 w-full min-w-0 rounded-none border border-white/15 bg-black/40 px-2.5 text-base text-white tabular-nums placeholder:text-white/45 transition focus:border-[var(--color-orange)]/60 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:opacity-40 sm:h-9 sm:text-[13px]";
export const panelLabel = "mb-1 block text-[11px] uppercase tracking-wider text-white/65";
export const panelHint = "text-[12px] leading-relaxed text-white/60";
export const panelTitle = "font-display text-[13px] uppercase tracking-tight text-white";
export const panelScroll =
  "cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:pr-3";
export const rowClass = "border border-white/10 bg-white/[0.03] px-3 py-2";

export function PanelSection({
  title,
  hint,
  aside,
  className = "",
  children,
}: {
  title: string;
  hint?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`min-w-0 ${className}`}>
      <Card className="p-3.5">
        <div className="mb-3 border-b border-white/10 pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={panelTitle}>{title}</h2>
            {aside}
          </div>
          {hint && <p className={`mt-1 ${panelHint}`}>{hint}</p>}
        </div>
        <div className="space-y-3">{children}</div>
      </Card>
    </section>
  );
}

export function GroupTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60">{children}</h3>;
}

export function Field({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className={panelLabel}>{label}</span>
      {children}
    </label>
  );
}

export function SelectField({ fieldClassName = "", ...props }: ComponentProps<typeof MenuSelect> & { fieldClassName?: string }) {
  const generated = useId();
  const id = props.id ?? generated;
  return (
    <div className={`min-w-0 ${fieldClassName}`}>
      <label htmlFor={id} className={panelLabel}>
        {props.label}
      </label>
      <MenuSelect {...props} id={id} />
    </div>
  );
}

export function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border border-white/10 bg-[var(--color-bg)]/40 px-3 py-1.5 sm:min-h-10">
      <span className="text-[12px] text-white/80">{label}</span>
      <Toggle checked={checked} label={label} onChange={onChange} />
    </label>
  );
}

/** Square checkbox backed by a native input, for selections and explicit confirmations. */
export function CheckRow({
  checked,
  onChange,
  disabled = false,
  className = "",
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label
      className={`relative flex min-h-11 items-center gap-2.5 py-1.5 text-[13px] leading-snug text-white/80 sm:min-h-9 ${
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:text-white"
      } ${className}`}
    >
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center border transition peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--color-orange)] ${
          checked ? "border-[var(--color-orange)] bg-[var(--color-orange)] text-black" : "border-white/30 bg-black/40"
        }`}
      >
        {checked && <CariIcon name="check" size={13} strokeWidth={2.6} />}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

const NOTICE_TONES = {
  error: "border-red-400/40 bg-red-500/10 text-red-200",
  success: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
  warning: "border-[var(--color-orange)]/40 bg-[var(--color-orange)]/10 text-white/85",
};

export function Notice({
  tone,
  role,
  className = "",
  children,
}: {
  tone: keyof typeof NOTICE_TONES;
  role?: "alert" | "status";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role={role} className={`shrink-0 border px-3 py-2 text-[12px] leading-relaxed ${NOTICE_TONES[tone]} ${className}`}>
      {children}
    </div>
  );
}

export function DataItem({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 border border-white/[0.08] bg-white/[0.02] px-3 py-2 ${className}`}>
      <dt className="text-[11px] uppercase tracking-wider text-white/55">{label}</dt>
      <dd className="mt-0.5 break-words text-[13px] tabular-nums text-white">{children}</dd>
    </div>
  );
}

export function Disclosure({
  summary,
  className = "",
  summaryClassName = "px-3 py-2",
  bodyClassName = "",
  children,
}: {
  summary: ReactNode;
  className?: string;
  summaryClassName?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={`flex min-h-10 w-full items-center gap-3 text-left transition hover:bg-white/[0.03] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-orange)] ${summaryClassName}`}
      >
        <span className="min-w-0 flex-1">{summary}</span>
        <CariIcon name="down" size={14} className={`shrink-0 text-white/50 transition ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={id} hidden={!open} className={bodyClassName}>
        {open && children}
      </div>
    </div>
  );
}

/* ---- Structured values ---- */

const NESTED_HIDDEN = new Set(["id", "image", "imagen_url", "kind", "groupId"]);

function describe(item: Record<string, unknown>, ctx: ValueContext): { text: string; used: string[] } {
  const nameKey = ["title", "titulo", "nombre"].find((k) => typeof item[k] === "string" && item[k]);
  const priceKey = ["price", "precio"].find((k) => typeof item[k] === "number");
  const name = nameKey ? String(item[nameKey]) : typeof item.id === "string" ? (namedId(item.id, ctx.names) ?? item.id) : "";
  if (!name) return { text: "", used: [] };
  const parts = [typeof item.qty === "number" ? `${item.qty}× ${name}` : name];
  const details: string[] = [];
  if (priceKey && (item[priceKey] !== 0 || typeof item.qty === "number")) {
    details.push(`${typeof item.qty === "number" ? "" : "+"}${formatValue(priceKey, item[priceKey], ctx)}`);
  }
  if (item.requerido === true) details.push("obligatorio");
  if (typeof item.max === "number" && item.max > 1) details.push(`hasta ${item.max}`);
  if (item.disponible === false) details.push("no disponible");
  if (details.length) parts.push(details.join(", "));
  const used = ["qty", "price", "precio", "requerido", "max", "disponible"].filter(
    (k) => typeof item[k] === "number" || typeof item[k] === "boolean",
  );
  return { text: parts.join(" · "), used: nameKey ? [nameKey, ...used] : used };
}

function NestedList({ entries, ctx, depth }: { entries: [string, unknown][]; ctx: ValueContext; depth: number }) {
  if (!entries.length) return null;
  return (
    <dl className="space-y-0.5">
      {entries.map(([k, v]) => (
        <div key={k} className="flex flex-wrap gap-x-1.5">
          <dt className="text-white/50">{fieldLabel(k)}:</dt>
          <dd className="min-w-0">
            <ValueView field={k} value={v} ctx={ctx} depth={depth + 1} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function NestedItem({ item, ctx, depth }: { item: Record<string, unknown>; ctx: ValueContext; depth: number }) {
  const { text, used } = describe(item, ctx);
  const notes = typeof item.notes === "string" ? item.notes : "";
  const others = Object.entries(item).filter(
    ([k, v]) =>
      !used.includes(k) &&
      !NESTED_HIDDEN.has(k) &&
      !(k === "notes" && notes) &&
      v !== null &&
      v !== "" &&
      !(Array.isArray(v) && v.length === 0),
  );
  return (
    <li>
      {text && <span className="block">{text}</span>}
      {notes && <span className="block text-[11px] text-white/55">{notes}</span>}
      {others.length > 0 && (
        <div className={`text-[11px] ${text ? "mt-0.5 border-l border-white/10 pl-2 text-white/65" : ""}`}>
          <NestedList entries={others} ctx={{ ...ctx, siblings: item }} depth={depth} />
        </div>
      )}
      {!text && !notes && !others.length && "—"}
    </li>
  );
}

export function ValueView({
  field,
  value,
  ctx = {},
  depth = 0,
}: {
  field: string;
  value: unknown;
  ctx?: ValueContext;
  depth?: number;
}) {
  if (Array.isArray(value)) {
    if (!value.length) return <span className="text-white/45">Ninguno</span>;
    if (depth > 4) return <span>{value.length} elementos</span>;
    if (value.every((v) => typeof v !== "object" || v === null)) {
      return <span>{value.map((v) => formatValue(field, v, ctx)).join(", ")}</span>;
    }
    return (
      <ul className="space-y-1">
        {value.map((v, i) =>
          isRecord(v) ? (
            <NestedItem key={i} item={v} ctx={ctx} depth={depth} />
          ) : (
            <li key={i}>
              <ValueView field={field} value={v} ctx={ctx} depth={depth + 1} />
            </li>
          ),
        )}
      </ul>
    );
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (!entries.length) return <span className="text-white/45">—</span>;
    if (depth > 4) return <span>{entries.length} campos</span>;
    return <NestedList entries={entries} ctx={{ ...ctx, siblings: value }} depth={depth} />;
  }
  const text = formatValue(field, value, ctx);
  const title = typeof value === "string" && isUuid(value) && value !== text ? value : undefined;
  return <span title={title}>{text}</span>;
}
