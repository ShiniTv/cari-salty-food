import { lazy, Suspense } from "react";
import { StaffAuthGate } from "../staff/StaffAuthGate";
import { StaffShellSkeleton } from "../ui/Skeletons";

const LazyKitchenDisplay = lazy(() =>
  import("./KitchenDisplay").then((m) => ({ default: m.KitchenDisplay })),
);

/** Route gate for `/cocina`: downloads KDS chunks only after `cocina`/`gm` role is verified. */
export function KitchenGate() {
  return (
    <StaffAuthGate route="/cocina">
      {(session) => (
        <Suspense fallback={<StaffShellSkeleton route="/cocina" />}>
          <LazyKitchenDisplay session={session} />
        </Suspense>
      )}
    </StaffAuthGate>
  );
}
