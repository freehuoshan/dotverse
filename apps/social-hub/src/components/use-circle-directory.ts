import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { appErr, type CircleRecordV1 } from '@research/shared-types';
import type { SocialHubController } from '../services/hub-controller.js';
import { hubDiagnostics } from '../services/diagnostics.js';

async function readDirectory(controller: SocialHubController) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      controller.adapter.chain.listCircles(),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 6500); }),
    ]);
  } catch {
    return appErr('HOST_UNAVAILABLE', 'Circle directory request failed');
  } finally {
    clearTimeout(timer);
  }
}

export function useCircleDirectory(controller: SocialHubController, select: Dispatch<SetStateAction<string>>) {
  const [circles, setCircles] = useState<readonly CircleRecordV1[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    if (document.visibilityState === 'hidden') return;
    const id = ++requestId.current;
    setStatus('loading');
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await readDirectory(controller);
      if (requestId.current !== id) return;
      if (result?.ok && (result.value.length > 0 || attempt === 2)) {
        setCircles(result.value);
        select((previous) => result.value.some((circle) => circle.circleId === previous)
          ? previous : result.value[0]?.circleId ?? previous);
        setStatus('ready');
        return;
      }
      if (!result || attempt === 2) {
        const error = result?.ok === false ? result.error : null;
        hubDiagnostics.record({ action: 'circles.list', ok: false, level: 'warn',
          errorCode: error?.code ?? 'HOST_UNAVAILABLE', message: error?.message ?? 'Circle directory request timed out' });
        setStatus('failed');
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (requestId.current !== id) return;
    }
  }, [controller, select]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') requestId.current++;
      else void refresh();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    void refresh();
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      requestId.current++;
    };
  }, [refresh]);

  return { circles, status, refresh };
}
