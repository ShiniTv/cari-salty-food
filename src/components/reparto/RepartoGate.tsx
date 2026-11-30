import { lazy, Suspense } from "react";
import { StaffAuthGate } from "../staff/StaffAuthGate";
import { StaffShellSkeleton } from "../ui/Skeletons";

const LazyRepartidorApp = lazy(() =>
  import("./RepartidorApp").then((m) => ({ default: m.RepartidorApp })),
);

/** Route gate for `/reparto`: downloads delivery chunks only after `repartidor` role is verified. */
export function RepartoGate() {
  return (
    <StaffAuthGate route="/reparto">
      {(session) => (
        <Suspense fallback={<StaffShellSkeleton route="/reparto" />}>
          <LazyRepartidorApp session={session} />
        </Suspense>
      )}
    </StaffAuthGate>
  );
}
