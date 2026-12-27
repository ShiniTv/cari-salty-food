import { isCleanInstallation } from "../../lib/installation";
import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { CariIcon, CariMorphIcon } from "../ui/CariIcon";
import { useModalLock } from "../../lib/useModalLock";
import { useBrand } from "../../lib/useBrand";
import { resolveMediaSrc } from "../../lib/img";

/**
 * Staff chrome that mirrors the public `Header.astro`: frosted hairline bar,
 * script logo left, centered nav, icon actions right. Sections that don't fit
 * as flat links live in an Apple-style flyout that expands under the bar.
 */

export type StaffNavItem = {
  id: string;
  label: string;
  description?: string;
  badge?: number;
  /** Set for cross-screen navigation (`/pos`, `/cocina`); otherwise `onSelect` fires. */
  href?: string;
};

export type StaffNavEntry =
  | { kind: "link"; item: StaffNavItem }
  | { kind: "group"; id: string; label: string; items: StaffNavItem[] };

export type StaffUser = { email: string; name?: string | null; roleLabel: string };

function formatStaffDisplayName(user: StaffUser): string {
  const raw = user.name?.trim();
  if (raw && !raw.includes("@")) return raw;
  const fallback = (raw || user.email || "").trim();
  const at = fallback.indexOf("@");
  return at > 0 ? fallback.slice(0, at) : fallback;
}

const triggerClass =
  "inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold tracking-[0.01em] transition-colors duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";

const iconBtnClass =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--color-muted)] transition hover:text-[var(--color-white)] active:scale-[0.95] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] disabled:cursor-not-allowed disabled:opacity-40 md:h-8 md:w-8";

/** Compact circular control matching the public header search/bag buttons. */
export const StaffIconButton = forwardRef<
  HTMLButtonElement,
  {
    label: string;
    onClick?: () => void;
    /** When set, exposes `aria-pressed` for toggles (sound, etc.). */
    pressed?: boolean;
    expanded?: boolean;
    hasPopup?: "dialog" | "menu" | "true";
    disabled?: boolean;
    className?: string;
    children: ReactNode;
  }
>(function StaffIconButton(
  { label, onClick, pressed, expanded, hasPopup, disabled = false, className = "", children },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-haspopup={hasPopup}
      disabled={disabled}
      className={`${iconBtnClass} ${className}`}
    >
      {children}
    </button>
  );
});

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 10 6"
      width="8"
      height="5"
      aria-hidden="true"
      className={`ml-0.5 shrink-0 transition-transform duration-[var(--duration-base)] ${open ? "-rotate-180" : ""}`}
    >
      <path
        d="M1 1l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CountBadge({ value }: { value: number }) {
  return (
    <span className="min-w-4 bg-[var(--color-orange)] px-1 text-center text-[10px] font-bold leading-4 tabular-nums text-black">
      {value}
    </span>
  );
}

function ScriptMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const src = logoUrl ? resolveMediaSrc(logoUrl) : "";
  if (src) {
    return <img src={src} alt="" className="h-7 w-auto max-h-7 max-w-[7.5rem] object-contain" />;
  }
  const custom = isCleanInstallation() || name.trim().toLowerCase() !== "cari salty food";
  return (
    <span
      className={
        custom
          ? "max-w-[9.5rem] truncate font-display text-[0.92rem] uppercase leading-none tracking-tight text-[var(--color-orange)] transition-opacity duration-[var(--duration-base)] hover:opacity-70"
          : "font-script text-[1.4rem] leading-none text-[var(--color-orange)] transition-opacity duration-[var(--duration-base)] hover:opacity-70"
      }
      aria-hidden="true"
    >
      {custom ? name : "cari"}
    </span>
  );
}

export function StaffHeader({
  eyebrow,
  gateLabel,
  nav = [],
  sheetNav,
  activeId,
  onSelect,
  actions,
  user,
  homeHref = "/",
}: {
  /** Small caption next to the logo: "Caja", "Cocina", "GM". */
  eyebrow?: string;
  /** Centered public-nav caption for the signed-out gate (no display type). */
  gateLabel?: string;
  nav?: StaffNavEntry[];
  /** Mobile sheet links. Defaults to `nav`. POS uses this so the sheet does not repeat the tab bar. */
  sheetNav?: StaffNavEntry[];
  activeId?: string;
  onSelect?: (id: string) => void;
  /** Right slot: sound, search, logout — prefer `StaffIconButton`s. */
  actions?: ReactNode;
  user?: StaffUser;
  /** Staff screens send the logo back to the role home, not the public site. */
  homeHref?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [height, setHeight] = useState(0);
  const brand = useBrand();
  const [sheetOpen, setSheetOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const closeSheet = useCallback(() => setSheetOpen(false), []);
  useModalLock({ open: sheetOpen, containerRef: sheetRef, onClose: closeSheet });

  const openGroup = useCallback((id: string) => {
    setOpenId(id);
    setExpanded(true);
  }, []);

  const collapse = useCallback(() => setExpanded(false), []);

  const groups = nav.flatMap((e) => (e.kind === "group" ? [e] : []));
  const openGroupData = groups.find((g) => g.id === openId) ?? null;

  // Height drives the expand animation, so it has to be re-read whenever the
  // rendered group or the viewport changes.
  useLayoutEffect(() => {
    if (!expanded) {
      setHeight(0);
      return;
    }
    const measure = () => {
      // Below `md` the triggers are gone and the sheet takes over.
      if (window.innerWidth < 768) {
        setExpanded(false);
        return;
      }
      const el = contentRef.current;
      if (el) setHeight(el.offsetHeight);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [expanded, openId]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        collapse();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = contentRef.current?.querySelectorAll<HTMLElement>("a, button");
      if (!items || items.length === 0) return;
      e.preventDefault();
      const list = Array.from(items);
      const index = list.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === "ArrowDown"
          ? list[(index + 1 + list.length) % list.length]
          : list[(index - 1 + list.length) % list.length];
      next?.focus();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node)) return;
      if (headerRef.current?.contains(e.target)) return;
      collapse();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [expanded, collapse]);

  const pick = (item: StaffNavItem) => {
    collapse();
    setSheetOpen(false);
    if (!item.href) onSelect?.(item.id);
  };

  const groupIsActive = (items: StaffNavItem[]) => items.some((i) => !i.href && i.id === activeId);
  const totalBadges = nav.reduce((sum, entry) => {
    if (entry.kind === "link") return sum + (entry.item.badge ?? 0);
    return sum + entry.items.reduce((n, i) => n + (i.badge ?? 0), 0);
  }, 0);

  return (
    <header ref={headerRef} className="sticky top-0 z-[60] shrink-0 isolate">
      {expanded && (
        <div
          className="staff-scrim fixed inset-0 z-0 hidden bg-black/55 md:block"
          aria-hidden="true"
          onClick={collapse}
        />
      )}

      {/* z-[60] stays above .staff-sheet (z-[55]) and below drawers (z-[80]) */}
      <div className="staff-globalnav relative z-[60] border-b border-[var(--color-border)] pt-[env(safe-area-inset-top)]">
        <div className="relative mx-auto flex h-[var(--header-h)] w-[var(--container-wide)] items-center justify-between gap-3 overflow-hidden">
          <div className="flex min-w-0 items-center gap-2.5 md:flex-1">
            <a href={homeHref} className="inline-flex items-center gap-2.5" aria-label={brand.nombre}>
              <ScriptMark name={brand.nombre} logoUrl={brand.logoUrl} />
              {eyebrow ? (
                <span className="font-display text-[11px] uppercase tracking-[0.2em] text-white/65">
                  {eyebrow}
                </span>
              ) : null}
            </a>
          </div>

          {nav.length > 0 ? (
          <nav
            className="hidden shrink-0 items-center gap-0.5 md:flex"
            aria-label="Secciones"
          >
            {nav.map((entry) => {
              if (entry.kind === "link") {
                const active = entry.item.id === activeId;
                return (
                  <button
                    key={entry.item.id}
                    type="button"
                    title={entry.item.description}
                    aria-label={entry.item.description || undefined}
                    aria-current={active ? "page" : undefined}
                    onClick={() => pick(entry.item)}
                    onPointerEnter={() => expanded && collapse()}
                    className={`${triggerClass} ${
                      active
                        ? "text-[var(--color-white)]"
                        : "text-[var(--color-muted)] hover:text-[var(--color-white)]"
                    }`}
                  >
                    {entry.item.label}
                    {entry.item.badge ? <CountBadge value={entry.item.badge} /> : null}
                  </button>
                );
              }

              const open = expanded && openId === entry.id;
              const active = groupIsActive(entry.items);
              const badge = entry.items.reduce((n, i) => n + (i.badge ?? 0), 0);
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-expanded={open}
                  onClick={() => (open ? collapse() : openGroup(entry.id))}
                  onPointerEnter={() => expanded && openGroup(entry.id)}
                  className={`${triggerClass} ${
                    open || active
                      ? "text-[var(--color-white)]"
                      : "text-[var(--color-muted)] hover:text-[var(--color-white)]"
                  }`}
                >
                  {entry.label}
                  {badge ? <CountBadge value={badge} /> : null}
                  <Chevron open={open} />
                </button>
              );
            })}
          </nav>
          ) : gateLabel ? (
            <p className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[12px] font-semibold tracking-[0.01em] text-[var(--color-muted)]">
              {gateLabel}
            </p>
          ) : null}

          <div className="flex min-w-0 items-center gap-1 md:flex-1 md:justify-end">
            {user && (
              <span
                className="mr-1.5 hidden shrink-0 items-baseline gap-1 text-[12px] text-white/55 lg:inline-flex"
                title={user.email ? `${user.roleLabel} · ${user.email}` : user.roleLabel}
              >
                <span className="text-white/80">{user.roleLabel}</span>
                {formatStaffDisplayName(user) &&
                formatStaffDisplayName(user).toLocaleLowerCase("es") !== user.roleLabel.toLocaleLowerCase("es") ? (
                  <span className="hidden max-w-28 truncate xl:inline">· {formatStaffDisplayName(user)}</span>
                ) : null}
              </span>
            )}
            {actions}
            {(sheetNav ?? nav).length > 0 && (
              <button
                type="button"
                onClick={() => setSheetOpen((o) => !o)}
                aria-expanded={sheetOpen}
                aria-label={
                  sheetOpen
                    ? "Cerrar menú"
                    : totalBadges > 0
                      ? `Abrir menú (${totalBadges} pendientes)`
                      : "Abrir menú"
                }
                className={`relative z-[60] md:hidden ${iconBtnClass}`}
              >
                <CariMorphIcon from="menu" to="x" active={sheetOpen} size={17} />
                {!sheetOpen && totalBadges > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-orange)] px-1 text-[9px] font-bold leading-none tabular-nums text-black">
                    {totalBadges > 99 ? "99+" : totalBadges}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Apple-style flyout: the wrapper animates its height, the contents fade in staggered */}
      <div
        className="staff-flyout absolute inset-x-0 top-full z-10 hidden overflow-hidden md:block"
        style={{ height }}
        onTransitionEnd={(e) => {
          if (e.propertyName === "height" && !expanded) setOpenId(null);
        }}
      >
        <div
          ref={contentRef}
          className="border-b border-[var(--color-border)] bg-[var(--color-header-solid)] backdrop-blur-2xl backdrop-saturate-150"
        >
          {openGroupData && (
            <div key={openGroupData.id} className="mx-auto w-[var(--container-wide)] py-8">
              <p
                className="staff-flyout-item text-[11px] font-semibold uppercase tracking-[0.2em] text-white/55"
                style={{ "--i": 0 } as CSSProperties}
              >
                {openGroupData.label}
              </p>
              <div className="mt-5 grid gap-x-12 gap-y-1 sm:grid-cols-2">
                {openGroupData.items.map((item, i) => (
                  <FlyoutItem
                    key={item.id}
                    item={item}
                    index={i + 1}
                    active={!item.href && item.id === activeId}
                    onPick={pick}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile: full-screen sheet, starts below header so top-bar close button stays visible */}
      {sheetOpen && (
        <div
          ref={sheetRef}
          className="staff-sheet cari-scroll-ghost fixed inset-x-0 bottom-0 top-[calc(var(--header-h)+env(safe-area-inset-top))] z-[55] flex flex-col overflow-y-auto overscroll-contain bg-[var(--color-bg)]/97 backdrop-blur-2xl md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navegación"
        >
          <nav className="mx-auto w-[var(--container-wide)] flex-1 py-6" aria-label="Secciones (móvil)">
            {(sheetNav ?? nav).map((entry) => (
              <div key={entry.kind === "link" ? entry.item.id : entry.id} className="mb-7 last:mb-0">
                {entry.kind === "group" && (
                  <p className="pb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/55">
                    {entry.label}
                  </p>
                )}
                {(entry.kind === "group" ? entry.items : [entry.item]).map((item) => {
                  const active = !item.href && item.id === activeId;
                  const Tag = item.href ? "a" : "button";
                  return (
                    <Tag
                      key={item.id}
                      {...(item.href ? { href: item.href } : { type: "button" as const })}
                      onClick={() => pick(item)}
                      aria-current={active ? "page" : undefined}
                      title={item.description}
                      className={`font-display flex min-h-11 w-full items-center gap-2.5 text-left text-[1.25rem] uppercase leading-none tracking-tight transition ${
                        active ? "text-[var(--color-orange)]" : "text-white/90 hover:text-white"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.badge ? <CountBadge value={item.badge} /> : null}
                      {item.href && (
                        <span aria-hidden="true" className="text-[1rem] text-white/45">
                          ›
                        </span>
                      )}
                    </Tag>
                  );
                })}
              </div>
            ))}
          </nav>
          {user && (
            <p className="mx-auto w-[var(--container-wide)] border-t border-white/10 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[12px] text-white/60">
              {user.roleLabel} · {user.email}
            </p>
          )}
        </div>
      )}
    </header>
  );
}

function FlyoutItem({
  item,
  index,
  active,
  onPick,
}: {
  item: StaffNavItem;
  index: number;
  active: boolean;
  onPick: (item: StaffNavItem) => void;
}) {
  const inner = (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2.5">
          <span
            className={`text-[19px] font-semibold tracking-tight transition-colors ${
              active ? "text-[var(--color-orange)]" : "text-white/85 group-hover:text-white"
            }`}
          >
            {item.label}
          </span>
          {item.badge ? <CountBadge value={item.badge} /> : null}
        </span>
        {item.description && (
          <span className="mt-0.5 block text-[13px] leading-snug text-white/65">{item.description}</span>
        )}
      </span>
      <span
        aria-hidden="true"
        className="mt-1 shrink-0 text-white/20 transition-transform duration-[var(--duration-fast)] group-hover:translate-x-0.5 group-hover:text-white/45"
      >
        ›
      </span>
    </>
  );

  const className =
    "staff-flyout-item group flex w-full items-start gap-3 border-b border-white/[0.06] py-3.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)]";
  const style = { "--i": index } as CSSProperties;

  return item.href ? (
    <a href={item.href} className={className} style={style} onClick={() => onPick(item)}>
      {inner}
    </a>
  ) : (
    <button
      type="button"
      className={className}
      style={style}
      aria-current={active ? "page" : undefined}
      onClick={() => onPick(item)}
    >
      {inner}
    </button>
  );
}

/**
 * Compact staff take on the public hero: brand aura, eyebrow, display headline.
 * Sits right under `StaffHeader` and names the current screen/section.
 */
export function StaffHero({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: ReactNode;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <section className="relative isolate overflow-hidden border-b border-[var(--color-border)]">
      <div className="cari-aura-card pointer-events-none absolute inset-0 -z-10 opacity-80" aria-hidden="true" />
      <div className="mx-auto flex w-[var(--container)] flex-wrap items-end justify-between gap-x-6 gap-y-4 py-6 sm:py-7">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-white/65">{eyebrow}</p>
          <h1 className="font-display mt-2 text-[clamp(1.6rem,1.1rem+2vw,2.4rem)] uppercase leading-[0.95] tracking-tight text-white">
            {title}
          </h1>
          {subtitle && <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-white/65">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
    </section>
  );
}

/** Re-export for callers that build header actions without importing CariIcon. */
export { CariIcon, CariMorphIcon };
