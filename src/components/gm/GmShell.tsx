import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useModalLock } from "../../lib/useModalLock";
import { CariIcon, CariMorphIcon } from "../ui/CariIcon";
import { StaffIconButton } from "../staff/StaffHeader";
import { STAFF_LINKS, TAB_GROUPS, type Tab } from "./tabs";

const RAIL_KEY = "cari-gm-rail";
const DESKTOP_MQ = "(min-width: 1280px)";

type GmUser = { email: string; name?: string | null; roleLabel: string };

function formatStaffDisplayName(user: GmUser): string {
  const raw = user.name?.trim();
  if (raw && !raw.includes("@")) return raw;
  const fallback = (raw || user.email || "").trim();
  const at = fallback.indexOf("@");
  return at > 0 ? fallback.slice(0, at) : fallback;
}

function readRailPreference(): boolean | null {
  try {
    const value = localStorage.getItem(RAIL_KEY);
    if (value === "expanded") return true;
    if (value === "collapsed") return false;
  } catch {
    /* private mode */
  }
  return null;
}

function writeRailPreference(expanded: boolean) {
  try {
    localStorage.setItem(RAIL_KEY, expanded ? "expanded" : "collapsed");
  } catch {
    /* private mode */
  }
}

function CountBadge({ value }: { value: number }) {
  return (
    <span className="min-w-4 bg-[var(--color-orange)] px-1 text-center text-[10px] font-bold leading-4 tabular-nums text-black">
      {value > 99 ? "99+" : value}
    </span>
  );
}

function NavBody({
  tab,
  expanded,
  pedidosPendientes,
  onSelect,
  onNavigate,
}: {
  tab: Tab;
  expanded: boolean;
  pedidosPendientes: number;
  onSelect: (id: Tab) => void;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex min-h-0 flex-1 flex-col" aria-label="Secciones">
      <div className="cari-scroll-ghost min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3">
        {TAB_GROUPS.map((group) => (
          <div key={group.id} className="mb-4 last:mb-0">
            {expanded ? (
              <p className="truncate px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {group.title}
              </p>
            ) : (
              <p className="sr-only">{group.title}</p>
            )}
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = item.id === tab;
                const badge = item.id === "pedidos" ? pedidosPendientes : 0;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      title={`${item.label} (${item.short})`}
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      onClick={() => {
                        onSelect(item.id);
                        onNavigate?.();
                      }}
                      className={`relative flex min-h-11 w-full items-center gap-2.5 px-2 text-left transition-colors duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                        expanded ? "" : "justify-center"
                      } ${
                        active
                          ? "bg-[var(--color-orange)] text-black"
                          : "text-white/75 hover:bg-white/[0.05] hover:text-white"
                      }`}
                    >
                      <CariIcon name={item.icon} size={18} />
                      {expanded ? (
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{item.label}</span>
                      ) : (
                        <span className="sr-only">{item.label}</span>
                      )}
                      {badge > 0 ? (
                        expanded ? (
                          <CountBadge value={badge} />
                        ) : (
                          <span className="absolute right-1 top-1 h-2 w-2 bg-[var(--color-orange)]" aria-hidden="true" />
                        )
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="shrink-0 border-t border-[var(--color-border)] px-2 py-3">
        {expanded ? (
          <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">Pantallas</p>
        ) : (
          <p className="sr-only">Pantallas</p>
        )}
        <ul className="flex flex-col gap-0.5">
          {STAFF_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                title={link.description}
                aria-label={link.label}
                onClick={() => onNavigate?.()}
                className={`flex min-h-11 w-full items-center gap-2.5 px-2 text-white/70 transition-colors duration-[var(--duration-fast)] hover:bg-white/[0.05] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                  expanded ? "" : "justify-center"
                }`}
              >
                <CariIcon name={link.icon} size={18} />
                {expanded ? (
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{link.label}</span>
                ) : (
                  <span className="sr-only">{link.label}</span>
                )}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}

export function GmShell({
  tab,
  sectionLabel,
  refreshing,
  pedidosPendientes,
  user,
  lastSavedAt,
  onSelect,
  onSearch,
  onLogout,
  children,
}: {
  tab: Tab;
  sectionLabel: string;
  refreshing: boolean;
  pedidosPendientes: number;
  user: GmUser;
  lastSavedAt: number | null;
  onSelect: (id: Tab) => void;
  onSearch: () => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [desktop, setDesktop] = useState(false);
  const [railExpanded, setRailExpanded] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useModalLock({ open: drawerOpen && !desktop, containerRef: drawerRef, onClose: closeDrawer });

  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_MQ);
    const sync = () => {
      setDesktop(mq.matches);
      if (mq.matches) setDrawerOpen(false);
    };
    sync();
    const pref = readRailPreference();
    setRailExpanded(pref ?? window.innerWidth >= 1440);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const toggleRail = () => {
    setRailExpanded((prev) => {
      const next = !prev;
      writeRailPreference(next);
      return next;
    });
  };

  const displayName = formatStaffDisplayName(user);

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-[var(--color-bg)] text-white">
        <aside
          className="gm-rail hidden h-full shrink-0 flex-col overflow-hidden border-r border-[var(--color-border)] bg-[var(--color-panel)] pt-[env(safe-area-inset-top)] xl:flex"
          data-expanded={railExpanded ? "true" : "false"}
        >
          <div
            className={`flex h-[var(--header-h)] shrink-0 items-center border-b border-[var(--color-border)] px-2 ${
              railExpanded ? "justify-between gap-2" : "justify-center"
            }`}
          >
            <a href="/" className="inline-flex min-w-0 items-center gap-2" aria-label="Cari Salty Food">
              <span className="font-script text-[1.35rem] leading-none text-[var(--color-orange)]" aria-hidden="true">
                cari
              </span>
              {railExpanded ? (
                <span className="font-display text-[11px] uppercase tracking-[0.2em] text-white/65">GM</span>
              ) : null}
            </a>
            {railExpanded ? (
              <StaffIconButton
                label="Colapsar secciones"
                expanded={railExpanded}
                onClick={toggleRail}
              >
                <CariIcon name="panelLeftClose" size={17} />
              </StaffIconButton>
            ) : null}
          </div>
          <NavBody
            tab={tab}
            expanded={railExpanded}
            pedidosPendientes={pedidosPendientes}
            onSelect={onSelect}
          />
        </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-[60] shrink-0 border-b border-[var(--color-border)] bg-[var(--color-header-solid)] pt-[env(safe-area-inset-top)]">
          <div className="flex h-[var(--header-h)] items-center gap-2 px-2 sm:px-3">
            <span className="xl:hidden">
              <StaffIconButton
                label={
                  drawerOpen
                    ? "Cerrar secciones"
                    : pedidosPendientes > 0
                      ? `Abrir secciones (${pedidosPendientes} pendientes)`
                      : "Abrir secciones"
                }
                expanded={drawerOpen}
                hasPopup="dialog"
                onClick={() => setDrawerOpen((open) => !open)}
              >
                <CariMorphIcon from="menu" to="x" active={drawerOpen} size={17} />
              </StaffIconButton>
            </span>
            {!railExpanded ? (
              <span className="hidden xl:inline-flex">
                <StaffIconButton label="Expandir secciones" expanded={false} onClick={toggleRail}>
                  <CariIcon name="panelLeft" size={17} />
                </StaffIconButton>
              </span>
            ) : null}

            <a href="/" className="inline-flex items-center gap-2 xl:hidden" aria-label="Cari Salty Food">
              <span className="font-script text-[1.35rem] leading-none text-[var(--color-orange)]" aria-hidden="true">
                cari
              </span>
              <span className="font-display text-[11px] uppercase tracking-[0.2em] text-white/65">GM</span>
            </a>

            <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight text-white">
              {sectionLabel}
              {refreshing ? <span className="sr-only"> · actualizando</span> : null}
            </h1>

            {lastSavedAt !== null ? (
              <span
                className="mr-1 hidden items-center gap-1.5 text-[12px] font-medium text-emerald-300/90 sm:inline-flex"
                title={`Última acción guardada ${new Date(lastSavedAt).toLocaleTimeString("es")}`}
              >
                <span className="flex h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                Guardado
              </span>
            ) : null}

            <span
              className="mr-1 hidden min-w-0 max-w-52 truncate text-[12px] text-white/55 lg:inline"
              title={user.email ? `${user.roleLabel} · ${user.email}` : user.roleLabel}
            >
              <span className="text-white/80">{user.roleLabel}</span>
              {displayName ? ` · ${displayName}` : ""}
            </span>

            <StaffIconButton label="Buscar en el panel (Ctrl+K)" onClick={onSearch}>
              <CariIcon name="search" size={17} />
            </StaffIconButton>
            <StaffIconButton label="Salir" onClick={onLogout}>
              <CariIcon name="logout" size={17} />
            </StaffIconButton>
          </div>
        </header>

        <div className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden px-3 sm:px-4">
          {children}
        </div>
      </div>

      <div className="xl:hidden">
          <div
            className="gm-scrim fixed inset-0 z-[65] bg-black/55"
            data-open={drawerOpen ? "true" : "false"}
            aria-hidden="true"
            onClick={closeDrawer}
          />
          <div
            ref={drawerRef}
            className="gm-drawer fixed inset-y-0 left-0 z-[70] flex w-[min(20rem,88vw)] flex-col border-r border-[var(--color-border)] bg-[var(--color-bg)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            data-open={drawerOpen ? "true" : "false"}
            role="dialog"
            aria-modal={drawerOpen}
            aria-label="Navegación"
            aria-hidden={!drawerOpen}
            inert={!drawerOpen ? true : undefined}
          >
            <div className="flex h-[var(--header-h)] shrink-0 items-center justify-between border-b border-[var(--color-border)] px-3">
              <span className="inline-flex items-center gap-2">
                <span className="font-script text-[1.35rem] leading-none text-[var(--color-orange)]" aria-hidden="true">
                  cari
                </span>
                <span className="font-display text-[11px] uppercase tracking-[0.2em] text-white/65">GM</span>
              </span>
              <StaffIconButton label="Cerrar secciones" onClick={closeDrawer}>
                <CariIcon name="x" size={17} />
              </StaffIconButton>
            </div>
            <NavBody
              tab={tab}
              expanded
              pedidosPendientes={pedidosPendientes}
              onSelect={onSelect}
              onNavigate={closeDrawer}
            />
            <p className="border-t border-white/10 px-4 py-3 text-[12px] text-white/60">
              {user.roleLabel}
              {user.email ? ` · ${user.email}` : ""}
            </p>
          </div>
      </div>
    </div>
  );
}
