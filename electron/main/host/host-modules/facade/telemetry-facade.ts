 







import { assistantMessageText as assistantMessageTextImpl } from "../team-runner";
import { formatBranchSummaryText as formatBranchSummaryTextImpl } from "../session-store";

export function buildTelemetryFacade() {
  return {
    telemetrySink: () => undefined,
    assistantMessageText: (messages: unknown): string =>
      assistantMessageTextImpl(messages as never),
    formatBranchSummaryText: (messages: unknown, options?: unknown): string | null =>
      formatBranchSummaryTextImpl(
        messages as never,
        options as never,
      ),
  };
}
