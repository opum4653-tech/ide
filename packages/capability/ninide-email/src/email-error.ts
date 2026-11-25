 

















export type EmailErrorCode =
  | "provider_unavailable"
  | "confirmation_required"
  | "invalid_input"
  | "operation_failed"
  | "operation_not_supported";

export class EmailError extends Error {
  constructor(
    readonly code: EmailErrorCode,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "EmailError";
  }
}