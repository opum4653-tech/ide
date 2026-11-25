 














import { useCallback, useEffect, useState } from "react";

import {
  AuditCenter,
  type AuditEvent as CenterEvent,
} from "@ninide/ui-audit-center";
import { auditClear, auditExport, auditList } from "@/lib/audit/audit-client";
import { confirm, save } from "@/lib/platform/electron-api";

import { setToast } from "@/stores/toast-store";

 




type SettingsAuditEvent = import("@/lib/audit/audit-client").AuditEvent;

function toCenterEvent(e: SettingsAuditEvent): CenterEvent {
   
  return e as unknown as CenterEvent;
}

export function AuditSettingsPanel() {
  const [events, setEvents] = useState<CenterEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await auditList({ limit: 200 });
      setEvents(result.events.map(toCenterEvent));
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ""));
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

   



  const handleExport = useCallback(async (format: "jsonl" | "json") => {
    const stamp = new Date().toISOString().slice(0, 10);
    const extension = format === "json" ? "json" : "jsonl";
    const target = await save({
      title: "Export Local Audit Log",
      defaultPath: `ninide-audit-${stamp}.${extension}`,
      filters: [{ name: format === "json" ? "JSON" : "JSON Lines", extensions: [extension] }],
    });
    if (!target) return;
    const result = await auditExport({ path: target, format });
    if (result.ok) {
      await reload();
      setToast(`Exported ${result.count ?? 0} audit event(s) (${((result.bytes ?? 0) / 1024).toFixed(1)} KB)`);
      return;
    }
    setError(result.error ?? "Export failed");
  }, [reload]);

   


  const handleClear = useCallback(async () => {
    const ok = await confirm(
      "Clear local audit log? This action cannot be undone. Ensure these events are no longer needed for diagnostics.",
      { tone: "danger", confirmLabel: "Clear" },
    );
    if (!ok) return;
    try {
      await auditClear();
      await reload();
      setToast("Cleared local audit log");
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ""));
    }
  }, [reload]);

  return (
    <AuditCenter
      events={events}
      loading={loading}
      error={error}
      pageSize={50}
      onLoad={reload}
      onExport={handleExport}
      onClear={handleClear}
    />
  );
}
