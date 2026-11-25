 










import { useGlobalConfirmStore } from "@/stores/global-confirm-store";
import { ConfirmDialog } from "@ninide/ui-dialogs";

export function GlobalConfirmHost(): React.ReactElement | null {
  const pending = useGlobalConfirmStore((state) => state.pending);
  const resolve = useGlobalConfirmStore((state) => state.resolve);
  if (!pending) return null;
  return (
    <ConfirmDialog
      open
      title={pending.title}
      {...(pending.description === undefined ? {} : { description: pending.description })}
      {...(pending.tone === undefined ? {} : { tone: pending.tone })}
      {...(pending.confirmLabel === undefined ? {} : { confirmLabel: pending.confirmLabel })}
      cancelLabel={pending.cancelLabel ?? "取消"}
      onConfirm={() => resolve(pending.id, true)}
      onCancel={() => resolve(pending.id, false)}
    />
  );
}