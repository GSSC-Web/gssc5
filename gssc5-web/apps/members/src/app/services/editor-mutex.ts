/** Header the backend reads on a modification of a held resource. */
export const EDITOR_MUTEX_HEADER = 'x-editor-mutex-secret';

/**
 * URL collection → editor resource prefix. Must match the backend mutex map
 * so a save carries the secret for the resource the editor holds.
 */
const RESOURCE_PREFIX: Record<string, string> = {
  sections: 'section',
  publications: 'publication',
  'research-tools': 'research-tool',
  announcements: 'announcement',
  events: 'event',
  templates: 'template',
  newsletters: 'newsletter',
  kvs: 'kvs',
  'site-trees': 'site-tree',
};

const secrets = new Map<string, string>();

/** Remember the secret for a resource this tab holds, or forget it. */
export function rememberEditorMutex(resourceId: string, secret: string | null): void {
  if (secret == null) secrets.delete(resourceId);
  else secrets.set(resourceId, secret);
}

/** Editor resource id for a modification URL, or null when the URL is not one resource overwrite. */
export function resourceIdFromPath(pathname: string): string | null {
  const path = pathname.split('?')[0] ?? pathname;
  const parts = path.split('/').filter((part) => part.length > 0);
  if (parts.length < 2) return null;
  const prefix = RESOURCE_PREFIX[parts[0] ?? ''];
  const id = parts[1];
  if (!prefix || id == null || id.length === 0) return null;
  return `${prefix}:${decodeURIComponent(id)}`;
}

function newsletterCuid(body: unknown): string | null {
  if (body == null) return null;
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const value = body.get('newsletterCuid');
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
  }
  if (typeof body === 'string') {
    try {
      return newsletterCuid(JSON.parse(body) as unknown);
    } catch {
      return null;
    }
  }
  if (typeof body === 'object' && 'newsletterCuid' in body) {
    const value = (body as { newsletterCuid?: unknown }).newsletterCuid;
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
  }
  return null;
}

/** Secret to attach to this request, when this tab holds the resource it would modify. */
export function editorMutexHeader(urlOrPath: string, body: unknown): string | null {
  let pathname = urlOrPath;
  try {
    pathname = new URL(urlOrPath, 'http://127.0.0.1').pathname;
  } catch {
    pathname = urlOrPath;
  }
  const fromPath = resourceIdFromPath(pathname);
  if (fromPath) return secrets.get(fromPath) ?? null;
  if (pathname.endsWith('/newsletter-files') || pathname.endsWith('/newsletter-files/')) {
    const cuid = newsletterCuid(body);
    if (!cuid) return null;
    return secrets.get(`newsletter:${cuid}`) ?? null;
  }
  return null;
}
