/** Site origins. A value published on the page wins; otherwise the build-time name. Empty when the deployment does not name one. */
declare const GSSC_PUBLIC_ORIGIN: string;
declare const GSSC_MEMBERS_ORIGIN: string;
declare const GSSC_BACKEND_ORIGIN: string;

export type OriginSlot = 'public' | 'members' | 'backend';

export type SiteOriginMap = Partial<Record<OriginSlot, string>>;

declare global {
  var __GSSC_SITE_ORIGINS__: SiteOriginMap | undefined;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

export function namedOrigin(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed === '' ? undefined : trimmed;
}

/**
 * An HTTPS page requests a non-loopback origin with HTTPS.
 * localhost and 127.0.0.1 stay on the scheme they were given.
 */
export function securePageOrigin(
  origin: string,
  locationLike: { protocol: string } | undefined,
): string {
  if (locationLike?.protocol !== 'https:') return origin;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return origin;
  }
  if (LOOPBACK_HOSTS.has(url.hostname) || url.protocol !== 'http:') return origin;
  url.protocol = 'https:';
  if (url.port === '80') url.port = '';
  return url.href.replace(/\/$/, '');
}

export function buildSlot(slot: OriginSlot): string | undefined {
  const published = globalThis.__GSSC_SITE_ORIGINS__;
  if (published != null && typeof published === 'object') {
    const fromPage = namedOrigin(published[slot]);
    if (fromPage) return fromPage;
  }
  if (slot === 'public' && typeof GSSC_PUBLIC_ORIGIN === 'string') {
    return namedOrigin(GSSC_PUBLIC_ORIGIN);
  }
  if (slot === 'members' && typeof GSSC_MEMBERS_ORIGIN === 'string') {
    return namedOrigin(GSSC_MEMBERS_ORIGIN);
  }
  if (slot === 'backend' && typeof GSSC_BACKEND_ORIGIN === 'string') {
    return namedOrigin(GSSC_BACKEND_ORIGIN);
  }
  return undefined;
}
