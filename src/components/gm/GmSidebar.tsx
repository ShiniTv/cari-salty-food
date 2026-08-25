import { ROUTE_LABELS } from "../../lib/roles";
import { ScriptLogo, Icon } from "./ui";

export type Tab =
  | "menu"
  | "pedidos"
  | "ventas"
  | "promos"
  | "media"
  | "contenido"
  | "reseñas"
  | "equipo";

export type TabItem = { id: Tab; label: string; short: string };

/**
 * Grouped navigation. A single row of seven tabs stopped fitting in the header, and
 * grouping also makes it obvious which sections change the public site.
 */
export const TAB_GROUPS: { title: string; items: TabItem[] }[] = [
  {
    title: "Operación",
    items: [
      { id: "pedidos", label: "Pedidos", short: "O" },
      { id: "ventas", label: "Ventas", short: "V" },
    ],
  },
  {
    title: "Catálogo",
    items: [
      { id: "menu", label: "Menú", short: "M" },
      { id: "promos", label: "Promos", short: "P" },
    ],
  },
  {
    title: "Sitio",
    items: [
      { id: "media", label: "Imágenes", short: "I" },
      { id: "reseñas", label: "Reseñas", short: "R" },
      { id: "contenido", label: "Contenido", short: "C" },
    ],
  },
  {
    title: "Administración",
    items: [{ id: "equipo", label: "Equipo", short: "E" }],
  },
];

export const TAB_ITEMS: TabItem[] = TAB_GROUPS.flatMap((g) => g.items);

/** Other staff screens an admin can jump to. */
const STAFF_LINKS = [
  { href: "/pos", label: ROUTE_LABELS["/pos"] },
  { href: "/cocina", label: ROUTE_LABELS["/cocina"] },
] as const;

export function GmSidebar({
  tab,
  onSelect,
  email,
  pedidosBadge,
  onClose,
}: {
  tab: Tab;
  onSelect: (tab: Tab) => void;
  email: string;
  /** Count of orders needing attention, shown next to "Pedidos". */
  pedidosBadge?: number;
  /** Only set in the mobile drawer. */
  onClose?: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-white/10 px-5">
        <button
          type="button"
          onClick={() => {
            onSelect("pedidos");
            onClose?.();
          }}
          aria-label="Ir al inicio del panel"
          className="flex min-w-0 items-center gap-2.5"
        >
          <ScriptLogo size="text-[1.35rem]" />
          <span className="font-display text-[13px] uppercase tracking-tight text-white/70">GM</span>
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="inline-flex h-9 w-9 items-center justify-center text-white/50 transition hover:text-white"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-4" aria-label="Secciones del panel">
        {TAB_GROUPS.map((group) => (
          <div key={group.title} className="mb-5 last:mb-0">
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/25">
              {group.title}
            </p>
            <ul>
              {group.items.map((item) => {
                const active = tab === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => {
                        onSelect(item.id);
                        onClose?.();
                      }}
                      className={`group flex min-h-11 w-full items-center gap-2 border-l-2 px-3 text-left text-[14px] font-medium transition duration-[var(--duration-fast)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-orange)] ${
                        active
                          ? "border-[var(--color-orange)] bg-white/[0.06] text-white"
                          : "border-transparent text-white/50 hover:bg-white/[0.03] hover:text-white"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.id === "pedidos" && pedidosBadge ? (
                        <span className="shrink-0 bg-[var(--color-orange)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-black">
                          {pedidosBadge}
                        </span>
                      ) : (
                        <kbd className="shrink-0 text-[10px] uppercase tracking-wider text-white/20 group-hover:text-white/35">
                          {item.short}
                        </kbd>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        <div className="mt-6 border-t border-white/10 pt-4">
          <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/25">
            Otras pantallas
          </p>
          {STAFF_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="flex min-h-11 items-center gap-2 border-l-2 border-transparent px-3 text-[14px] font-medium text-white/50 transition hover:bg-white/[0.03] hover:text-white"
            >
              <span className="min-w-0 flex-1 truncate">{link.label}</span>
              <span aria-hidden="true" className="text-white/25">
                ›
              </span>
            </a>
          ))}
        </div>
      </nav>

      <div className="shrink-0 border-t border-white/10 px-5 py-3.5">
        <p className="truncate text-[12px] text-white/35" title={email}>
          {email}
        </p>
      </div>
    </div>
  );
}
