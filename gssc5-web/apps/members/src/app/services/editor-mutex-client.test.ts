import { expect, test } from 'vitest';
import { HttpEditorMutex } from './editor-mutex-client';

function jsonResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
  });
}

test('HttpEditorMutex uses Eden Treaty for acquire, keepalive, and release', async () => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    if (url.endsWith('/editor-mutex/keepalive')) return jsonResponse(204);
    if (url.endsWith('/editor-mutex/release')) return jsonResponse(204);
    if (calls.filter((call) => call.url.endsWith('/editor-mutex')).length === 1) {
      return jsonResponse(403);
    }
    if (calls.filter((call) => call.url.endsWith('/editor-mutex')).length === 2) {
      return jsonResponse(409);
    }
    return jsonResponse(200, { secret: 'hold-1', intervalMs: 15000 });
  }) as typeof fetch;

  try {
    const client = new HttpEditorMutex();
    expect(await client.acquire('section:1')).toBeNull();
    expect(await client.acquire('section:1')).toBeNull();
    expect(await client.acquire('section:1')).toEqual({ secret: 'hold-1', intervalMs: 15000 });
    expect(await client.keepalive('section:1', 'hold-1')).toBe(true);
    await client.release('section:1', 'hold-1');
  } finally {
    globalThis.fetch = original;
  }

  expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
    '/editor-mutex',
    '/editor-mutex',
    '/editor-mutex',
    '/editor-mutex/keepalive',
    '/editor-mutex/release',
  ]);
  expect(calls.every((call) => call.init?.credentials === 'include')).toBe(true);
  expect(calls.every((call) => call.init?.method === 'POST')).toBe(true);
});
