import { describe, expect, test } from 'vitest';
import { BACKEND_ORIGIN, backend, resolveBackendOrigin } from './backend';

describe('BACKEND_ORIGIN', () => {
  test('defaults to localhost:3000 when location is unavailable', () => {
    expect(resolveBackendOrigin(undefined)).toBe('http://localhost:3000');
  });

  test('mirrors loopback hostname for same-site Login Token cookies', () => {
    expect(
      resolveBackendOrigin({ protocol: 'http:', hostname: '127.0.0.1' }),
    ).toBe('http://127.0.0.1:3000');
    expect(
      resolveBackendOrigin({ protocol: 'http:', hostname: 'localhost' }),
    ).toBe('http://localhost:3000');
  });

  // @relation(GSSC-MLLR-784, scope=range_start, role=Test)
  test('uses a named deployment origin, otherwise loopback or localhost:3000', () => {
    expect(resolveBackendOrigin(undefined, '')).toBe('http://localhost:3000');
    expect(
      resolveBackendOrigin({ protocol: 'http:', hostname: '127.0.0.1' }, ''),
    ).toBe('http://127.0.0.1:3000');
    expect(
      resolveBackendOrigin({ protocol: 'http:', hostname: 'localhost' }, 'http://backend.internal:3000/'),
    ).toBe('http://backend.internal:3000');
    expect(
      resolveBackendOrigin(
        { protocol: 'https:', hostname: 'members.dev.stanislausgenealogy.org' },
        'http://backend.dev.stanislausgenealogy.org',
      ),
    ).toBe('https://backend.dev.stanislausgenealogy.org');
    expect(
      resolveBackendOrigin(
        { protocol: 'https:', hostname: 'members.dev.stanislausgenealogy.org' },
        'http://backend.dev.stanislausgenealogy.org:80/',
      ),
    ).toBe('https://backend.dev.stanislausgenealogy.org');
    expect(
      resolveBackendOrigin(
        { protocol: 'https:', hostname: 'members.dev.stanislausgenealogy.org' },
        'https://backend.dev.stanislausgenealogy.org',
      ),
    ).toBe('https://backend.dev.stanislausgenealogy.org');
    expect(
      resolveBackendOrigin(
        { protocol: 'https:', hostname: 'members.dev.stanislausgenealogy.org' },
        'http://localhost:3000',
      ),
    ).toBe('http://localhost:3000');
    expect(
      resolveBackendOrigin(
        { protocol: 'https:', hostname: 'members.dev.stanislausgenealogy.org' },
        'http://127.0.0.1:3000',
      ),
    ).toBe('http://127.0.0.1:3000');
    const previous = globalThis.__GSSC_SITE_ORIGINS__;
    globalThis.__GSSC_SITE_ORIGINS__ = {
      backend: 'http://backend.dev.stanislausgenealogy.org/',
    };
    try {
      expect(
        resolveBackendOrigin({
          protocol: 'https:',
          hostname: 'members.dev.stanislausgenealogy.org',
        }),
      ).toBe('https://backend.dev.stanislausgenealogy.org');
    } finally {
      globalThis.__GSSC_SITE_ORIGINS__ = previous;
    }
  });
  // @relation(GSSC-MLLR-784, scope=range_end, role=Test)

  test('keeps the module export aligned with the harness location', () => {
    expect(BACKEND_ORIGIN).toMatch(/^https?:\/\/(localhost|127\.0\.0\.1):3000$/);
  });
});

test('members treaty load sends the Login Token cookie', async () => {
  const credentials: Array<RequestCredentials | undefined> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    credentials.push(init?.credentials);
    return new Response('[]', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    await backend.announcements.get();
  } finally {
    globalThis.fetch = original;
  }
  expect(credentials.length).toBeGreaterThan(0);
  expect(credentials.every((value) => value === 'include')).toBe(true);
});
