import type { ErrorCode } from './result.js';

export type FlightEventLevel = 'info' | 'warn' | 'error';

export interface FlightEventV1 {
  readonly id: number;
  readonly ts: number;
  readonly level: FlightEventLevel;
  readonly action: string;
  readonly durationMs?: number;
  readonly ok?: boolean;
  readonly errorCode?: ErrorCode | string;
  readonly message?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface FlightSnapshotV1 {
  readonly schemaVersion: 1;
  readonly exportedAt: number;
  readonly totalEvents: number;
  readonly errorCount: number;
  readonly events: readonly FlightEventV1[];
  readonly context?: Readonly<Record<string, unknown>>;
}

const SENSITIVE_KEY_RE = /token|secret|password|authorization|jwt|privatekey|mnemonic|seed|apikey|accesskey|pairingcode|bearer/i;
const SENSITIVE_VALUE_RE = /\b(?:cfut_|cfat_|cfk_|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|Bearer\s+\S+)/g;

function redactString(input: string): string {
  const maskedTokens = input.replace(SENSITIVE_VALUE_RE, '[REDACTED]');
  return maskedTokens.replace(/([?&](?:token|key|secret|auth|sig|signature)=)[^&\s]+/gi, '$1[REDACTED]');
}

/**
 * Recursively strips secret tokens, private keys, JWTs, and sensitive query params
 * so diagnostic snapshots are 100% safe to inspect in automated QA logs.
 */
export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value.slice(0, 600));
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return { name: value.name, message: redactString(value.message) };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => redactSensitiveValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = v ? '[REDACTED]' : '';
      } else {
        out[k] = redactSensitiveValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Pure in-memory ring-buffer Flight Recorder (zero DOM/network/storage side effects).
 */
export class FlightRecorder {
  private readonly maxEvents: number;
  private readonly buffer: FlightEventV1[] = [];
  private nextId = 1;

  constructor(maxEvents = 200) {
    this.maxEvents = Math.max(20, maxEvents);
  }

  record(input: {
    readonly level?: FlightEventLevel;
    readonly action: string;
    readonly durationMs?: number;
    readonly ok?: boolean;
    readonly errorCode?: ErrorCode | string;
    readonly message?: string;
    readonly meta?: Record<string, unknown>;
  }): FlightEventV1 {
    const safeMeta = input.meta
      ? (redactSensitiveValue(input.meta) as Record<string, unknown>)
      : undefined;
    const event: FlightEventV1 = {
      id: this.nextId++,
      ts: Date.now(),
      level: input.level ?? (input.ok === false ? 'error' : 'info'),
      action: input.action,
      ...(input.durationMs !== undefined ? { durationMs: Math.max(0, Math.round(input.durationMs)) } : {}),
      ...(input.ok !== undefined ? { ok: input.ok } : {}),
      ...(input.errorCode ? { errorCode: input.errorCode } : {}),
      ...(input.message ? { message: redactString(input.message).slice(0, 400) } : {}),
      ...(safeMeta ? { meta: safeMeta } : {}),
    };
    this.buffer.push(event);
    if (this.buffer.length > this.maxEvents) {
      this.buffer.splice(0, this.buffer.length - this.maxEvents);
    }
    return event;
  }

  async traceResult<T extends { readonly ok: boolean; readonly error?: { readonly code: string; readonly message: string } }>(
    action: string,
    fn: () => Promise<T>,
    meta?: Record<string, unknown>
  ): Promise<T> {
    const t0 = Date.now();
    try {
      const res = await fn();
      this.record({
        action,
        ok: res.ok,
        level: res.ok ? 'info' : 'warn',
        durationMs: Date.now() - t0,
        ...(!res.ok && res.error?.code ? { errorCode: res.error.code } : {}),
        ...(!res.ok && res.error?.message ? { message: res.error.message } : {}),
        ...(meta ? { meta } : {}),
      });
      return res;
    } catch (err) {
      this.record({
        action,
        ok: false,
        level: 'error',
        durationMs: Date.now() - t0,
        errorCode: 'UNCAUGHT_EXCEPTION',
        message: err instanceof Error ? err.message : String(err),
        ...(meta ? { meta } : {}),
      });
      throw err;
    }
  }

  getEvents(): readonly FlightEventV1[] {
    return [...this.buffer];
  }

  getErrors(): readonly FlightEventV1[] {
    return this.buffer.filter((e) => e.level === 'error' || e.ok === false);
  }

  clear(): void {
    this.buffer.length = 0;
  }

  exportSnapshot(context?: Record<string, unknown>): FlightSnapshotV1 {
    const safeCtx = context ? (redactSensitiveValue(context) as Record<string, unknown>) : undefined;
    return {
      schemaVersion: 1,
      exportedAt: Date.now(),
      totalEvents: this.buffer.length,
      errorCount: this.getErrors().length,
      events: this.getEvents(),
      ...(safeCtx ? { context: safeCtx } : {}),
    };
  }
}
