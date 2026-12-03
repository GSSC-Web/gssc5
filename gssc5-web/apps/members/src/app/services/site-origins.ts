/** Build-time site origins. Empty when the deployment does not name one. */
declare const GSSC_PUBLIC_ORIGIN: string;
declare const GSSC_MEMBERS_ORIGIN: string;
declare const GSSC_BACKEND_ORIGIN: string;

export type OriginSlot = 'public' | 'members' | 'backend';

export function namedOrigin(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed === '' ? undefined : trimmed;
}

export function buildSlot(slot: OriginSlot): string | undefined {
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
