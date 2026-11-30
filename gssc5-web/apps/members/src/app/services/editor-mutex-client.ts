import { InjectionToken } from '@angular/core';
import { BACKEND_ORIGIN } from './backend';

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

async function postMutex(path: string, json: unknown): Promise<Response> {
  return fetch(`${BACKEND_ORIGIN}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(json),
  });
}

/** Get, keepalive, and release on the existing HTTP API. */
export class HttpEditorMutex implements EditorMutexClient {
  async acquire(resourceId: string): Promise<EditorMutexGrant | null> {
    const response = await postMutex('/editor-mutex', { resourceId });
    if (response.status === 409 || !response.ok) return null;
    const body = (await response.json()) as EditorMutexGrant;
    if (typeof body.secret !== 'string' || typeof body.intervalMs !== 'number') return null;
    return body;
  }

  async keepalive(resourceId: string, secret: string): Promise<boolean> {
    const response = await postMutex('/editor-mutex/keepalive', { resourceId, secret });
    return response.status === 204;
  }

  async release(resourceId: string, secret: string): Promise<void> {
    await postMutex('/editor-mutex/release', { resourceId, secret });
  }
}
