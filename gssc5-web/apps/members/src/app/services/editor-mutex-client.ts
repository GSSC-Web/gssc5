import { InjectionToken } from '@angular/core';
import { backend } from './backend';

export interface EditorMutexGrant {
  secret: string;
  intervalMs: number;
}

/** Remote modification hold. Absent in unit tests that keep the in-tab registry. */
export interface EditorMutexClient {
  acquire(resourceId: string): Promise<EditorMutexGrant | null>;
  keepalive(resourceId: string, secret: string): Promise<boolean>;
  release(resourceId: string, secret: string): Promise<void>;
}

export const EDITOR_MUTEX_CLIENT = new InjectionToken<EditorMutexClient>('EDITOR_MUTEX_CLIENT');

type TreatyCall = {
  data: unknown;
  error: unknown;
  status: number;
};

function asGrant(data: unknown): EditorMutexGrant | null {
  if (!data || typeof data !== 'object') return null;
  const body = data as { secret?: unknown; intervalMs?: unknown };
  if (typeof body.secret !== 'string' || typeof body.intervalMs !== 'number') return null;
  return { secret: body.secret, intervalMs: body.intervalMs };
}

/** Get, keepalive, and release through the credentialed Eden Treaty client. */
export class HttpEditorMutex implements EditorMutexClient {
  async acquire(resourceId: string): Promise<EditorMutexGrant | null> {
    const result = (await backend['editor-mutex'].post({ resourceId })) as TreatyCall;
    if (result.status === 403 || result.status === 409 || result.error || result.status !== 200) {
      return null;
    }
    return asGrant(result.data);
  }

  async keepalive(resourceId: string, secret: string): Promise<boolean> {
    const result = (await backend['editor-mutex'].keepalive.post({
      resourceId,
      secret,
    })) as TreatyCall;
    return result.status === 204;
  }

  async release(resourceId: string, secret: string): Promise<void> {
    await backend['editor-mutex'].release.post({ resourceId, secret });
  }
}
