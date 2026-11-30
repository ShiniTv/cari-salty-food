import { lazy, Suspense } from "react";
import { StaffAuthGate } from "../staff/StaffAuthGate";
import { StaffShellSkeleton } from "../ui/Skeletons";

const LazyGmApp = lazy(() => import("./GmApp").then((m) => ({ default: m.GmApp })));

/** Route gate for `/gm`: downloads GM chunks only after `gm` role is verified. */
export function GmGate() {
  return (
    <StaffAuthGate route="/gm" allowMagicLink>
      {(session) => (
        <Suspense fallback={<StaffShellSkeleton route="/gm" />}>
          <LazyGmApp session={session} />
        </Suspense>
      )}
    </StaffAuthGate>
  );
}
