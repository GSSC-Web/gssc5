import { TestBed } from '@angular/core/testing';
import { EDITOR_MUTEX_CLIENT, type EditorMutexClient, type EditorMutexGrant } from '../editor-mutex-client';
import { editorMutexHeader, rememberEditorMutex } from '../editor-mutex';
import { EditorSession } from './editor-session';

test('EditorSession exclusive and concurrent holds', () => {
  const session = new EditorSession();

  expect(session.tryAcquire('a', 'h1')).toBe(true);
  expect(session.tryAcquire('b', 'h2')).toBe(true);
  expect(session.tryAcquire('a', 'h2')).toBe(false);
  expect(session.isHeldByOther('a', 'h2')).toBe(true);
  expect(session.isHeldByOther('a', 'h1')).toBe(false);

  session.release('a', 'h2');
  expect(session.tryAcquire('a', 'h2')).toBe(false);

  session.release('a', 'h1');
  expect(session.tryAcquire('a', 'h2')).toBe(true);
});

class RecordingMutex implements EditorMutexClient {
  holds = new Map<string, string>();

  async acquire(resourceId: string): Promise<EditorMutexGrant | null> {
    if (this.holds.has(resourceId)) return null;
    const secret = `secret-${resourceId}`;
    this.holds.set(resourceId, secret);
    return { secret, intervalMs: 60_000 };
  }

  async keepalive(resourceId: string, secret: string): Promise<boolean> {
    return this.holds.get(resourceId) === secret;
  }

  async release(resourceId: string, secret: string): Promise<void> {
    if (this.holds.get(resourceId) === secret) this.holds.delete(resourceId);
  }
}

test('each editor instance is its own mutex holder', async () => {
  const remote = new RecordingMutex();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: EDITOR_MUTEX_CLIENT, useValue: remote }],
  });
  const first = TestBed.runInInjectionContext(() => new EditorSession());
  const second = TestBed.runInInjectionContext(() => new EditorSession());

  await expect(first.tryAcquire('section:1', 'tab-a')).resolves.toBe(true);
  await expect(second.tryAcquire('section:1', 'tab-b')).resolves.toBe(false);
  await expect(second.tryAcquire('publication:9', 'tab-b')).resolves.toBe(true);
  expect(editorMutexHeader('/sections/1', null)).toBe('secret-section:1');
  expect(editorMutexHeader('/newsletter-files', { newsletterCuid: 'issue-1' })).toBeNull();
  rememberEditorMutex('newsletter:issue-1', 'secret-newsletter:issue-1');
  expect(editorMutexHeader('http://localhost:3000/newsletter-files', { newsletterCuid: 'issue-1' })).toBe(
    'secret-newsletter:issue-1',
  );

  first.release('section:1', 'tab-a');
  second.release('publication:9', 'tab-b');
  expect(remote.holds.size).toBe(0);
  rememberEditorMutex('newsletter:issue-1', null);
});
