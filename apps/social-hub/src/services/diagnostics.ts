import {
  FlightRecorder,
  type FlightEventV1,
  type FlightSnapshotV1,
} from '@research/shared-types';

export interface DotVerseDiagnosticsHandle {
  readonly version: string;
  getEvents: () => readonly FlightEventV1[];
  getErrors: () => readonly FlightEventV1[];
  exportSnapshot: (extra?: Record<string, unknown>) => FlightSnapshotV1;
  clear: () => void;
}

export const hubDiagnostics = new FlightRecorder(250);

let contextProvider: (() => Record<string, unknown>) | null = null;

export function registerDiagnosticsContextProvider(
  provider: () => Record<string, unknown>
): void {
  contextProvider = provider;
}

export function installGlobalDiagnosticsHandle(version = '1.8.0'): DotVerseDiagnosticsHandle {
  const handle: DotVerseDiagnosticsHandle = {
    version,
    getEvents: () => hubDiagnostics.getEvents(),
    getErrors: () => hubDiagnostics.getErrors(),
    exportSnapshot: (extra?: Record<string, unknown>) =>
      hubDiagnostics.exportSnapshot({
        ...(contextProvider ? contextProvider() : {}),
        ...(extra ?? {}),
      }),
    clear: () => hubDiagnostics.clear(),
  };
  try {
    (globalThis as unknown as { __DOTVERSE_DIAG__?: DotVerseDiagnosticsHandle }).__DOTVERSE_DIAG__ = handle;
  } catch {
    // Ignore read-only global environments
  }
  return handle;
}
