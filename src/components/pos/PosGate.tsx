import { lazy, Suspense } from "react";
import { StaffAuthGate } from "../staff/StaffAuthGate";
import { StaffShellSkeleton } from "../ui/Skeletons";

const LazyPosApp = lazy(() => import("./PosApp").then((m) => ({ default: m.PosApp })));

/** Route gate for `/pos`: downloads POS chunks only after `gm`/`recepcion` role is verified. */
export function PosGate() {
  return (
    <StaffAuthGate route="/pos">
      {(session) => (
        <Suspense fallback={<StaffShellSkeleton route="/pos" />}>
          <LazyPosApp session={session} />
        </Suspense>
      )}
    </StaffAuthGate>
  );
}
