import type { StaffRoute } from "../../lib/roles";

const pulse = "motion-safe:animate-pulse bg-white/[0.06]";
const pulseSoft = "motion-safe:animate-pulse bg-white/[0.04]";

/** Base skeleton bar with reduced-motion support. */
export function SkeletonBar({ className = "h-3 w-24" }: { className?: string }) {
  return <div aria-hidden="true" className={`${pulse} ${className}`} />;
}

export const SkeletonBlock = SkeletonBar;

/** Structural shell skeleton shown while resolving staff auth or redirecting by role. */
export function StaffShellSkeleton({
  route,
  message,
}: {
  route?: StaffRoute;
  message?: string;
}) {
  return (
    <div
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg)] text-white"
      role="status"
      aria-live="polite"
    >
      {route === "/gm" ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="hidden h-full w-14 shrink-0 flex-col gap-2 border-r border-[var(--color-border)] bg-[var(--color-panel)] p-2 xl:flex">
            <SkeletonBar className="mx-auto h-5 w-8" />
            {Array.from({ length: 8 }).map((_, i) => (
              <SkeletonBar key={i} className="mx-auto h-8 w-8" />
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="border-b border-[var(--color-border)] bg-[var(--color-header-solid)]">
              <div className="flex h-[var(--header-h)] items-center justify-between gap-4 px-3">
                <div className="flex items-center gap-3">
                  <SkeletonBar className="h-5 w-14 xl:hidden" />
                  <SkeletonBar className="h-3.5 w-16" />
                </div>
                <div className="flex items-center gap-2">
                  <SkeletonBar className="h-7 w-7 rounded-full" />
                  <SkeletonBar className="h-7 w-7 rounded-full" />
                </div>
              </div>
            </div>
            {message ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
                <div className="h-8 w-8 rounded-full border-2 border-[var(--color-orange)]/40 border-t-[var(--color-orange)] motion-safe:animate-spin" />
                <p className="text-[14px] text-white/65">{message}</p>
              </div>
            ) : (
              <GmSplitPanelSkeleton />
            )}
          </div>
        </div>
      ) : (
        <>
      <div className="border-b border-[var(--color-border)] bg-[var(--color-header-solid)]">
        <div className="mx-auto flex h-[var(--header-h)] w-[var(--container)] items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SkeletonBar className="h-5 w-14" />
            <SkeletonBar className="h-3 w-12" />
          </div>
          <div className="hidden items-center gap-3 md:flex">
            <SkeletonBar className="h-3.5 w-16" />
            <SkeletonBar className="h-3.5 w-16" />
            <SkeletonBar className="h-3.5 w-20" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBar className="h-7 w-7 rounded-full" />
            <SkeletonBar className="h-7 w-7 rounded-full" />
          </div>
        </div>
      </div>

      {message ? (
        <div className="mx-auto flex w-[var(--container)] flex-1 flex-col items-center justify-center gap-3 text-center">
          <div className={`h-8 w-8 rounded-full border-2 border-[var(--color-orange)]/40 border-t-[var(--color-orange)] motion-safe:animate-spin`} />
          <p className="text-[14px] text-white/65">{message}</p>
        </div>
      ) : route === "/cocina" ? (
        <KitchenBoardSkeleton />
      ) : route === "/salon" ? (
        <SalonFloorSkeleton />
      ) : route === "/reparto" ? (
        <RepartoListSkeleton />
      ) : route === "/pos" ? (
        <PosRegisterSkeleton />
      ) : (
        <GmSplitPanelSkeleton />
      )}
        </>
      )}
      <span className="sr-only">{message || "Cargando pantalla"}</span>
    </div>
  );
}

/** POS Register: product catalog grid + ticket column. */
export function PosRegisterSkeleton() {
  return (
    <div className="mx-auto grid w-[var(--container)] flex-1 gap-6 py-5 lg:grid-cols-[minmax(0,1fr)_22rem]" role="status">
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <SkeletonBar className="h-10 flex-1" />
          <SkeletonBar className="h-10 w-28" />
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className={`flex flex-col gap-2 border border-white/[0.06] p-3 ${pulseSoft}`}>
              <SkeletonBar className="h-20 w-full" />
              <SkeletonBar className="h-3.5 w-4/5" />
              <SkeletonBar className="h-3 w-1/3" />
            </div>
          ))}
        </div>
      </div>
      <div className="hidden flex-col gap-3 border border-white/[0.06] bg-white/[0.02] p-4 lg:flex">
        <SkeletonBar className="h-5 w-32" />
        <SkeletonBar className="h-9 w-full" />
        <div className="flex-1 space-y-2.5 pt-2">
          <SkeletonBar className="h-12 w-full" />
          <SkeletonBar className="h-12 w-full" />
          <SkeletonBar className="h-12 w-full" />
        </div>
        <SkeletonBar className="h-11 w-full" />
      </div>
      <span className="sr-only">Cargando caja</span>
    </div>
  );
}

/** POS WebOrders / OpenTabs card grid skeleton. */
export function PosCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-3 md:grid-cols-2" role="status">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-3 border border-white/[0.08] bg-[var(--color-panel)] p-4">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBar className="h-4 w-24" />
            <SkeletonBar className="h-5 w-20" />
          </div>
          <SkeletonBar className="h-3 w-48" />
          <div className="space-y-1.5 border-y border-white/[0.06] py-2.5">
            <SkeletonBar className="h-3 w-3/4" />
            <SkeletonBar className="h-3 w-2/3" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <SkeletonBar className="h-5 w-20" />
            <SkeletonBar className="h-9 w-28" />
          </div>
        </div>
      ))}
      <span className="sr-only">Cargando pedidos</span>
    </div>
  );
}

/** CajaArqueo: 4 KPI cards + breakdown rows. */
export function CajaArqueoSkeleton() {
  return (
    <div className="space-y-5" role="status">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2 border border-white/[0.08] bg-[var(--color-panel)] p-4">
            <SkeletonBar className="h-2.5 w-20" />
            <SkeletonBar className="h-7 w-28" />
            <SkeletonBar className="h-2.5 w-24" />
          </div>
        ))}
      </div>
      <div className="space-y-2 border border-white/[0.08] bg-[var(--color-panel)] p-4">
        <SkeletonBar className="h-4 w-44" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between border-t border-white/[0.06] py-2.5">
            <SkeletonBar className="h-3.5 w-36" />
            <SkeletonBar className="h-3.5 w-20" />
          </div>
        ))}
      </div>
      <span className="sr-only">Cargando arqueo de caja</span>
    </div>
  );
}

/** Salón floor-plan skeleton. */
export function SalonFloorSkeleton() {
  return (
    <div className="mx-auto w-[var(--container)] flex-1 space-y-5 py-5" role="status">
      <div className="flex items-center justify-between">
        <SkeletonBar className="h-4 w-32" />
        <SkeletonBar className="h-8 w-24" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="space-y-3 border border-white/[0.08] bg-[var(--color-panel)] p-4">
            <div className="flex items-center justify-between">
              <SkeletonBar className="h-6 w-16" />
              <SkeletonBar className="h-5 w-14" />
            </div>
            <SkeletonBar className="h-3 w-24" />
            <SkeletonBar className="h-4 w-20" />
          </div>
        ))}
      </div>
      <span className="sr-only">Cargando mesas del salón</span>
    </div>
  );
}

/** Kitchen KDS 3-column skeleton. */
export function KitchenBoardSkeleton() {
  return (
    <div className="mx-auto grid w-[var(--container)] flex-1 gap-4 py-5 md:grid-cols-3" role="status">
      {Array.from({ length: 3 }).map((_, col) => (
        <div key={col} className="space-y-3 border border-white/[0.07] bg-white/[0.015] p-3">
          <div className="flex items-center justify-between pb-1">
            <SkeletonBar className="h-4 w-28" />
            <SkeletonBar className="h-5 w-8" />
          </div>
          {Array.from({ length: 2 }).map((__, card) => (
            <div key={card} className="space-y-2.5 border border-white/[0.08] bg-[var(--color-panel)] p-3.5">
              <div className="flex justify-between">
                <SkeletonBar className="h-4 w-20" />
                <SkeletonBar className="h-4 w-12" />
              </div>
              <SkeletonBar className="h-3 w-full" />
              <SkeletonBar className="h-3 w-4/5" />
              <SkeletonBar className="h-10 w-full" />
            </div>
          ))}
        </div>
      ))}
      <span className="sr-only">Cargando tablero de cocina</span>
    </div>
  );
}

/** Repartidor shift header + delivery cards skeleton. */
export function RepartoListSkeleton() {
  return (
    <div className="mx-auto w-[var(--container)] max-w-2xl flex-1 space-y-4 py-5" role="status">
      <div className="flex items-center justify-between border border-white/[0.08] bg-[var(--color-panel)] p-4">
        <div className="space-y-2">
          <SkeletonBar className="h-4 w-36" />
          <SkeletonBar className="h-3 w-48" />
        </div>
        <SkeletonBar className="h-10 w-28" />
      </div>
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="space-y-3 border border-white/[0.08] bg-[var(--color-panel)] p-4">
          <div className="flex items-center justify-between">
            <SkeletonBar className="h-4 w-24" />
            <SkeletonBar className="h-5 w-20" />
          </div>
          <SkeletonBar className="h-3.5 w-3/4" />
          <SkeletonBar className="h-3 w-1/2" />
          <div className="grid grid-cols-2 gap-2 pt-1">
            <SkeletonBar className="h-11 w-full" />
            <SkeletonBar className="h-11 w-full" />
          </div>
        </div>
      ))}
      <span className="sr-only">Cargando entregas</span>
    </div>
  );
}

/** GM split panel skeleton (form + list). */
export function GmSplitPanelSkeleton() {
  return (
    <div className="mx-auto grid w-[var(--container)] flex-1 gap-6 py-5 md:grid-cols-[20rem_minmax(0,1fr)]" role="status">
      <div className="space-y-3 border border-white/[0.08] bg-[var(--color-panel)] p-4">
        <SkeletonBar className="h-4 w-32" />
        <SkeletonBar className="h-10 w-full" />
        <SkeletonBar className="h-10 w-full" />
        <SkeletonBar className="h-10 w-full" />
        <SkeletonBar className="h-10 w-32" />
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 border border-white/[0.08] bg-[var(--color-panel)] p-3.5">
            <div className="space-y-2">
              <SkeletonBar className="h-4 w-40" />
              <SkeletonBar className="h-3 w-56" />
            </div>
            <SkeletonBar className="h-8 w-20" />
          </div>
        ))}
      </div>
      <span className="sr-only">Cargando sección</span>
    </div>
  );
}

/** GM PedidosDesk skeleton. */
export function GmPedidosSkeleton() {
  return (
    <div className="grid flex-1 gap-4 md:grid-cols-[22rem_minmax(0,1fr)]" role="status">
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2 border border-white/[0.08] bg-[var(--color-panel)] p-3.5">
            <div className="flex justify-between">
              <SkeletonBar className="h-4 w-24" />
              <SkeletonBar className="h-4 w-16" />
            </div>
            <SkeletonBar className="h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="hidden space-y-4 border border-white/[0.08] bg-[var(--color-panel)] p-5 md:block">
        <div className="flex items-center justify-between">
          <SkeletonBar className="h-6 w-36" />
          <SkeletonBar className="h-6 w-24" />
        </div>
        <SkeletonBar className="h-24 w-full" />
        <SkeletonBar className="h-32 w-full" />
      </div>
      <span className="sr-only">Cargando pedidos</span>
    </div>
  );
}

/** GM SalesDashboard 3-column skeleton. */
export function GmSalesSkeleton() {
  return (
    <div className="space-y-5" role="status">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2 border border-white/[0.08] bg-[var(--color-panel)] p-4">
            <SkeletonBar className="h-2.5 w-24" />
            <SkeletonBar className="h-7 w-28" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="space-y-3 border border-white/[0.08] bg-[var(--color-panel)] p-4">
            <SkeletonBar className="h-4 w-36" />
            {Array.from({ length: 5 }).map((__, r) => (
              <SkeletonBar key={r} className="h-7 w-full" />
            ))}
          </div>
        ))}
      </div>
      <span className="sr-only">Cargando ventas</span>
    </div>
  );
}

/** GM Contabilidad 4-KPI + 2-column breakdown skeleton. */
export function GmContabilidadSkeleton() {
  return (
    <div className="space-y-5" role="status">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2 border border-white/[0.08] bg-[var(--color-panel)] p-4">
            <SkeletonBar className="h-2.5 w-24" />
            <SkeletonBar className="h-7 w-32" />
            <SkeletonBar className="h-2.5 w-20" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="space-y-2.5 border border-white/[0.08] bg-[var(--color-panel)] p-4">
            <SkeletonBar className="h-4 w-44" />
            {Array.from({ length: 4 }).map((__, r) => (
              <SkeletonBar key={r} className="h-9 w-full" />
            ))}
          </div>
        ))}
      </div>
      <span className="sr-only">Cargando libro contable</span>
    </div>
  );
}

/** GM RepartoPanel live map + drivers list skeleton. */
export function GmRepartoSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]" role="status">
      <div className={`min-h-[340px] border border-white/[0.08] ${pulseSoft}`} />
      <div className="space-y-2.5">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2 border border-white/[0.08] bg-[var(--color-panel)] p-3.5">
            <SkeletonBar className="h-4 w-36" />
            <SkeletonBar className="h-3 w-48" />
          </div>
        ))}
      </div>
      <span className="sr-only">Cargando reparto</span>
    </div>
  );
}

/** GM MarcaPanel form + live preview skeleton. */
export function GmMarcaSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]" role="status">
      <div className="space-y-4 border border-white/[0.08] bg-[var(--color-panel)] p-5">
        <SkeletonBar className="h-5 w-48" />
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonBar key={i} className="h-11 w-full" />
          ))}
        </div>
      </div>
      <div className="space-y-4 border border-white/[0.08] bg-[var(--color-panel)] p-5">
        <SkeletonBar className="h-4 w-28" />
        <SkeletonBar className="h-36 w-full" />
        <SkeletonBar className="h-10 w-full" />
      </div>
      <span className="sr-only">Cargando identidad de marca</span>
    </div>
  );
}

/** GlobalSearch result rows skeleton. */
export function GlobalSearchSkeleton() {
  return (
    <div className="divide-y divide-white/[0.06] py-1" role="status">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <SkeletonBar className="h-11 w-11 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonBar className="h-3.5 w-36" />
            <SkeletonBar className="h-2.5 w-52" />
          </div>
          <SkeletonBar className="h-4 w-12" />
          <SkeletonBar className="h-8 w-8" />
        </div>
      ))}
      <span className="sr-only">Cargando menú</span>
    </div>
  );
}

/** PedidoPortal full layout skeleton (header + 4-phase progress + lines). */
export function PedidoPortalSkeleton() {
  return (
    <div className="space-y-6" role="status">
      <div className="border border-white/[0.08] bg-[var(--color-panel)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <SkeletonBar className="h-3 w-20" />
            <SkeletonBar className="h-7 w-36" />
          </div>
          <SkeletonBar className="h-7 w-28" />
        </div>
        <div className="mt-6 grid grid-cols-4 gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <SkeletonBar className="h-1.5 w-full" />
              <SkeletonBar className="h-2.5 w-14" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3 border border-white/[0.08] bg-[var(--color-panel)] p-5 sm:p-6">
        <SkeletonBar className="h-4 w-32" />
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between border-t border-white/[0.06] pt-3">
            <SkeletonBar className="h-4 w-44" />
            <SkeletonBar className="h-4 w-16" />
          </div>
        ))}
        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <SkeletonBar className="h-5 w-16" />
          <SkeletonBar className="h-6 w-24" />
        </div>
      </div>
      <span className="sr-only">Cargando pedido</span>
    </div>
  );
}

/** DeliveryTracker 260px map skeleton to prevent CLS on mount. */
export function DeliveryMapSkeleton() {
  return (
    <div className="space-y-3 border border-white/[0.08] bg-[var(--color-panel)] p-4" role="status">
      <div className="flex items-center justify-between">
        <SkeletonBar className="h-4 w-40" />
        <SkeletonBar className="h-3 w-24" />
      </div>
      <div className={`h-[260px] w-full ${pulseSoft}`} />
      <span className="sr-only">Cargando seguimiento en mapa</span>
    </div>
  );
}
