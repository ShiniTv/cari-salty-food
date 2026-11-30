import { lazy, Suspense } from "react";
import { StaffAuthGate } from "../staff/StaffAuthGate";
import { StaffShellSkeleton } from "../ui/Skeletons";

const LazySalonApp = lazy(() => import("./SalonApp").then((m) => ({ default: m.SalonApp })));

/** Route gate for `/salon`: downloads Salón chunks only after `mesero`/`gm` role is verified. */
export function SalonGate() {
  return (
    <StaffAuthGate route="/salon">
      {(session) => (
        <Suspense fallback={<StaffShellSkeleton route="/salon" />}>
          <LazySalonApp session={session} />
        </Suspense>
      )}
    </StaffAuthGate>
  );
}
