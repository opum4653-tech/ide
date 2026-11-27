 








import { memo } from "react";
import { Skeleton } from "@ninide/ui-primitives";

export const RoutePending = memo(function RoutePending({
  label = "Loading",
}: {
  label?: string;
}) {
  return (
    <div
      className="route-pending"
      role="status"
      aria-label={label}
      aria-live="polite"
      aria-busy="true"
    >
      <Skeleton count={4} height={22} containerClassName="route-pending__skeleton" />
    </div>
  );
});
