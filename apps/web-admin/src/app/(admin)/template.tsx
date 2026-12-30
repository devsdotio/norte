import { Suspense } from "react";

import { RouteReadyObserver } from "@/components/admin/navigation-pending";

/** Next remounts this on every page change; notify PendingMain at once so skeletons stop immediately. */
export default function AdminPageTransition({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <RouteReadyObserver />
      </Suspense>
      {children}
    </>
  );
}
