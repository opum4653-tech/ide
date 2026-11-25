 



































export type OutboxStatus = "pending" | "acked" | "dead";

export interface OutboxEvent {
   
  id: string;
   
  topic: string;
   
  tenantId: string;
   
  payload: Record<string, unknown>;
   
  attempts: number;
   
  status: OutboxStatus;
   
  createdAt: string;
   
  nextAttemptAt: string;
   
  lastError?: string;
   
  source?: string;
}

 



export interface OutboxStore {
  insert(event: OutboxEvent): Promise<void>;
  update(event: OutboxEvent): Promise<void>;
  loadDue(now: string, limit: number): Promise<OutboxEvent[]>;
  loadDead(limit: number): Promise<OutboxEvent[]>;
  loadById(id: string): Promise<OutboxEvent | null>;
}

export interface DeliveryContext {
  topic: string;
  tenantId: string;
  payload: Record<string, unknown>;
  attempt: number;
}

 



export type DeliveryFn = (ctx: DeliveryContext) => Promise<boolean>;

export interface OutboxConfig {
   
  batchSize?: number;
   
  maxAttempts?: number;
   
  baseBackoffSeconds?: number;
   
  maxBackoffSeconds?: number;
   
  jitterRatio?: number;
   
  now?: () => Date;
   
  idGenerator?: () => string;
   
  logger?: (message: string, meta?: Record<string, unknown>) => void;
}

export const DEFAULT_OUTBOX_CONFIG: Required<Omit<OutboxConfig, "logger" | "idGenerator" | "now">> = {
  batchSize: 50,
  maxAttempts: 8,
  baseBackoffSeconds: 30,
  maxBackoffSeconds: 3600,
  jitterRatio: 0.2,
};

export class WebhookOutbox {
  private readonly config: Required<Omit<OutboxConfig, "logger" | "idGenerator" | "now">>;
  private readonly nowFn: () => Date;
  private readonly idGen: () => string;
  private readonly logger: ((message: string, meta?: Record<string, unknown>) => void) | undefined;

  constructor(private readonly store: OutboxStore, config: OutboxConfig = {}) {
    this.config = { ...DEFAULT_OUTBOX_CONFIG, ...config };
    this.nowFn = config.now ?? (() => new Date());
    this.idGen = config.idGenerator ?? (() => crypto.randomUUID());
    this.logger = config.logger;
  }

   
  async enqueue(input: {
    id?: string;
    topic: string;
    tenantId: string;
    payload: Record<string, unknown>;
    source?: string;
    deliverAt?: Date;
  }): Promise<OutboxEvent> {
    const now = this.nowFn();
    const event: OutboxEvent = {
      id: input.id ?? this.idGen(),
      topic: input.topic,
      tenantId: input.tenantId,
      payload: input.payload,
      attempts: 0,
      status: "pending",
      createdAt: now.toISOString(),
      nextAttemptAt: (input.deliverAt ?? now).toISOString(),
      ...(input.source ? { source: input.source } : {}),
    };
    await this.store.insert(event);
    this.logger?.("outbox.enqueue", { id: event.id, topic: event.topic });
    return event;
  }

   
  async flush(deliver: DeliveryFn): Promise<{ sent: number; acked: number; failed: number; dead: number }> {
    const now = this.nowFn();
    const due = await this.store.loadDue(now.toISOString(), this.config.batchSize);
    let acked = 0;
    let failed = 0;
    let dead = 0;

    for (const event of due) {
      try {
        const ok = await deliver({
          topic: event.topic,
          tenantId: event.tenantId,
          payload: event.payload,
          attempt: event.attempts + 1,
        });
        if (ok) {
          const updated: OutboxEvent = { ...event, status: "acked", attempts: event.attempts + 1 };
          await this.store.update(updated);
          acked++;
          this.logger?.("outbox.acked", { id: event.id, topic: event.topic });
        } else {
          const updated = this.bumpFailure(event, "deliver returned false");
          await this.store.update(updated);
          failed++;
          if (updated.status === "dead") dead++;
        }
      } catch (err) {
        const updated = this.bumpFailure(event, err instanceof Error ? err.message : String(err));
        await this.store.update(updated);
        failed++;
        if (updated.status === "dead") dead++;
        this.logger?.("outbox.deliver.error", { id: event.id, error: updated.lastError });
      }
    }
    return { sent: due.length, acked, failed, dead };
  }

   
  async listDead(limit = 100): Promise<OutboxEvent[]> {
    return this.store.loadDead(limit);
  }

   
  async revive(id: string): Promise<OutboxEvent | null> {
    const event = await this.store.loadById(id);
    if (!event || event.status !== "dead") return event;
    const updated: OutboxEvent = {
      ...event,
      status: "pending",
      attempts: 0,
      nextAttemptAt: this.nowFn().toISOString(),
    };
    await this.store.update(updated);
    return updated;
  }

  private bumpFailure(event: OutboxEvent, errorMessage: string): OutboxEvent {
    const attempts = event.attempts + 1;
    const status: OutboxStatus = attempts >= this.config.maxAttempts ? "dead" : "pending";
    const nextAttemptAt = this.computeNextAttempt(attempts);
    return {
      ...event,
      attempts,
      status,
      lastError: errorMessage.slice(0, 500),
      nextAttemptAt: nextAttemptAt.toISOString(),
    };
  }

   
  private computeNextAttempt(attempts: number): Date {
    const exp = Math.min(
      this.config.baseBackoffSeconds * 2 ** Math.max(0, attempts - 1),
      this.config.maxBackoffSeconds,
    );
    const jitter = exp * this.config.jitterRatio * (Math.random() * 2 - 1);
    const delay = Math.max(1, exp + jitter);
    return new Date(this.nowFn().getTime() + delay * 1000);
  }
}

 
export class InMemoryOutboxStore implements OutboxStore {
  private readonly events = new Map<string, OutboxEvent>();

  async insert(event: OutboxEvent): Promise<void> {
    if (this.events.has(event.id)) {
      throw new Error(`Outbox event ${event.id} 已存在`);
    }
    this.events.set(event.id, event);
  }
  async update(event: OutboxEvent): Promise<void> {
    this.events.set(event.id, event);
  }
  async loadDue(now: string, limit: number): Promise<OutboxEvent[]> {
    const ts = new Date(now).getTime();
    return Array.from(this.events.values())
      .filter((e) => e.status === "pending" && new Date(e.nextAttemptAt).getTime() <= ts)
      .sort((a, b) => a.nextAttemptAt.localeCompare(b.nextAttemptAt))
      .slice(0, limit);
  }
  async loadDead(limit: number): Promise<OutboxEvent[]> {
    return Array.from(this.events.values())
      .filter((e) => e.status === "dead")
      .slice(0, limit);
  }
  async loadById(id: string): Promise<OutboxEvent | null> {
    return this.events.get(id) ?? null;
  }
}
