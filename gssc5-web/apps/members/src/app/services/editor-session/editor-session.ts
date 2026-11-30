import { Injectable, inject, signal } from '@angular/core';
import {
  EDITOR_MUTEX_CLIENT,
  type EditorMutexClient,
} from '../editor-mutex-client';
import { rememberEditorMutex } from '../editor-mutex';

/**
 * Exclusive-edit registry for Member Frontend Generic Editor instances.
 * Without a mutex client, holds stay in this tab. With one, each editor
 * instance is a holder on the backend, including a second tab.
 */
@Injectable({ providedIn: 'root' })
export class EditorSession {
  /** resourceId → holderId currently holding exclusive edit in this tab. */
  private readonly holders = new Map<string, string>();
  private readonly secrets = new Map<string, string>();
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();
  private readonly generation = new Map<string, number>();
  private readonly pending = new Map<string, string>();
  private remote: EditorMutexClient | null = null;

  /** Bumps when a backend hold is lost so editors re-read availability. */
  readonly revision = signal(0);

  constructor() {
    try {
      this.remote = inject(EDITOR_MUTEX_CLIENT, { optional: true });
    } catch {
      this.remote = null;
    }
  }

  // @relation(GSSC-MLLR-196, GSSC-MLLR-197, GSSC-MLLR-198, scope=range_start, role=Implementation)
  /**
   * Acquire exclusive edit for `resourceId`.
   * Returns false when another holder already has it.
   * Returns a promise when this session talks to the backend mutex.
   */
  tryAcquire(resourceId: string, holderId: string): boolean | Promise<boolean> {
    const current = this.holders.get(resourceId);
    if (current != null && current !== holderId) return false;
    if (current === holderId) return true;
    if (this.remote == null) {
      this.holders.set(resourceId, holderId);
      return true;
    }
    return this.acquireRemote(resourceId, holderId);
  }

  /** True when a different holder already owns exclusive edit for `resourceId` in this tab. */
  isHeldByOther(resourceId: string, holderId: string): boolean {
    const current = this.holders.get(resourceId);
    return current != null && current !== holderId;
  }

  /** Release exclusive edit when this holder still owns it. */
  release(resourceId: string, holderId: string): void {
    const owns =
      this.holders.get(resourceId) === holderId || this.pending.get(resourceId) === holderId;
    if (!owns) return;
    this.generation.set(resourceId, (this.generation.get(resourceId) ?? 0) + 1);
    this.pending.delete(resourceId);
    this.stopKeepalive(resourceId);
    this.holders.delete(resourceId);
    const secret = this.secrets.get(resourceId) ?? null;
    if (secret != null) {
      this.secrets.delete(resourceId);
      rememberEditorMutex(resourceId, null);
      void this.remote?.release(resourceId, secret);
    }
  }
  // @relation(GSSC-MLLR-196, GSSC-MLLR-197, GSSC-MLLR-198, scope=range_end, role=Implementation)

  private async acquireRemote(resourceId: string, holderId: string): Promise<boolean> {
    const remote = this.remote;
    if (remote == null) return false;
    const generation = this.generation.get(resourceId) ?? 0;
    this.pending.set(resourceId, holderId);
    const granted = await remote.acquire(resourceId);
    if (this.pending.get(resourceId) === holderId) this.pending.delete(resourceId);
    if ((this.generation.get(resourceId) ?? 0) !== generation) {
      if (granted) void remote.release(resourceId, granted.secret);
      return false;
    }
    if (granted == null) return false;
    this.holders.set(resourceId, holderId);
    this.secrets.set(resourceId, granted.secret);
    rememberEditorMutex(resourceId, granted.secret);
    this.startKeepalive(resourceId, holderId, granted.secret, granted.intervalMs);
    return true;
  }

  private startKeepalive(
    resourceId: string,
    holderId: string,
    secret: string,
    intervalMs: number,
  ): void {
    this.stopKeepalive(resourceId);
    const delay = Math.max(1, Math.floor(intervalMs / 2));
    const timer = setInterval(() => {
      void this.remote?.keepalive(resourceId, secret).then((ok) => {
        if (!ok && this.holders.get(resourceId) === holderId) {
          this.release(resourceId, holderId);
          this.revision.update((value) => value + 1);
        }
      });
    }, delay);
    this.timers.set(resourceId, timer);
  }

  private stopKeepalive(resourceId: string): void {
    const timer = this.timers.get(resourceId);
    if (timer != null) clearInterval(timer);
    this.timers.delete(resourceId);
  }
}
