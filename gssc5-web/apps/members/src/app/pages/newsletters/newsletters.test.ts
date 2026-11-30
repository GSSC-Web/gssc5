import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { routes } from '../../app.routes';
import { EditorSession } from '../../services/editor-session/editor-session';
import { MemberSession, memberSessionApi } from '../../services/member-session';
import {
  formatKeywordsInput,
  newsletterLabel,
  newslettersApi,
  parseKeywordsInput,
  parseRequiredInteger,
  type NewsletterEntry,
} from '../../services/newsletters-api';
import { nativeElement, setupMembersComponent, textContent } from '../../../test-harness';
import { NewslettersPage } from './newsletters';

function okResponse(data: unknown, status = 200) {
  return {
    data,
    error: null,
    response: new Response(null, { status }),
    status,
    headers: new Headers(),
  };
}

const sampleEntry: NewsletterEntry = {
  cuid: 'nl_1',
  volume: 42,
  number: 3,
  month: 11,
  year: 2026,
  filePath: 'file_abc',
  keywords: ['geology', 'newsletter'],
};

async function setupNewsletters(options?: {
  viewer?: { cuid: string; isAdmin?: boolean; isNewsletterEditor?: boolean };
  list?: NewsletterEntry[];
  get?: NewsletterEntry | null;
}): Promise<{
  fixture: Awaited<ReturnType<typeof setupMembersComponent<NewslettersPage>>>;
  root: HTMLElement;
  page: NewslettersPage;
  session: MemberSession;
  createdBodies: unknown[];
  patched: Array<{ cuid: string; body: unknown }>;
  uploaded: Array<{ cuid: string; fileName: string }>;
  removed: string[];
  restore: () => void;
}> {
  const originals = {
    challenge: memberSessionApi.challenge,
    getUser: memberSessionApi.getUser,
    login: memberSessionApi.login,
    logout: memberSessionApi.logout,
    list: newslettersApi.list,
    get: newslettersApi.get,
    create: newslettersApi.create,
    update: newslettersApi.update,
    remove: newslettersApi.remove,
    uploadFile: newslettersApi.uploadFile,
  };

  try {
    globalThis.localStorage?.removeItem('gssc.memberSessionToken');
    globalThis.localStorage?.removeItem('gssc.memberDisplayName');
  } catch {
    // ignore
  }

  const viewer = options?.viewer ?? {
    cuid: 'user_1',
    isAdmin: false,
    isNewsletterEditor: true,
  };
  const list = options?.list ?? [sampleEntry];
  const createdBodies: unknown[] = [];
  const patched: Array<{ cuid: string; body: unknown }> = [];
  const uploaded: Array<{ cuid: string; fileName: string }> = [];
  const removed: string[] = [];

  memberSessionApi.challenge = (async () =>
    okResponse({ status: 'valid', cuid: viewer.cuid })) as typeof memberSessionApi.challenge;
  memberSessionApi.getUser = (async () =>
    okResponse({
      cuid: viewer.cuid,
      firstName: 'Ada',
      lastName: 'Lovelace',
      username: 'ada',
      isAdmin: viewer.isAdmin === true,
      isUserMod: false,
      isNewsletterEditor: viewer.isNewsletterEditor === true,
    })) as typeof memberSessionApi.getUser;
  memberSessionApi.login = (async () => okResponse({ status: 'ok' })) as typeof memberSessionApi.login;
  memberSessionApi.logout = (async () => okResponse(null, 204)) as typeof memberSessionApi.logout;

  newslettersApi.list = (async () => okResponse(list)) as typeof newslettersApi.list;
  newslettersApi.get = (async (cuid: string) => {
    if (options?.get === null) return okResponse(null, 404);
    const entry = options?.get ?? list.find((row) => row.cuid === cuid) ?? sampleEntry;
    return okResponse({ ...entry, cuid });
  }) as typeof newslettersApi.get;
  newslettersApi.create = (async (body) => {
    createdBodies.push(body);
    return okResponse({ ...body, cuid: 'nl_new' });
  }) as typeof newslettersApi.create;
  newslettersApi.update = (async (cuid, body) => {
    patched.push({ cuid, body });
    return okResponse({
      cuid,
      volume: body.volume ?? sampleEntry.volume,
      number: body.number ?? sampleEntry.number,
      month: body.month ?? sampleEntry.month,
      year: body.year ?? sampleEntry.year,
      filePath: body.filePath ?? sampleEntry.filePath,
      keywords: body.keywords ?? sampleEntry.keywords,
    });
  }) as typeof newslettersApi.update;
  newslettersApi.remove = (async (cuid: string) => {
    removed.push(cuid);
    return okResponse(null, 204);
  }) as typeof newslettersApi.remove;
  newslettersApi.uploadFile = (async (file, newsletterCuid) => {
    uploaded.push({ cuid: newsletterCuid, fileName: file.name });
    return { data: { cuid: newsletterCuid, path: `newsletters/${newsletterCuid}` }, error: null };
  }) as typeof newslettersApi.uploadFile;

  TestBed.resetTestingModule();
  const fixture = await setupMembersComponent(NewslettersPage, {
    providers: [provideRouter(routes), EditorSession, MemberSession],
  });
  const session = TestBed.inject(MemberSession);
  await session.whenReady();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  return {
    fixture,
    root: nativeElement(fixture),
    page: fixture.componentInstance,
    session,
    createdBodies,
    patched,
    uploaded,
    removed,
    restore: () => {
      memberSessionApi.challenge = originals.challenge;
      memberSessionApi.getUser = originals.getUser;
      memberSessionApi.login = originals.login;
      memberSessionApi.logout = originals.logout;
      newslettersApi.list = originals.list;
      newslettersApi.get = originals.get;
      newslettersApi.create = originals.create;
      newslettersApi.update = originals.update;
      newslettersApi.remove = originals.remove;
      newslettersApi.uploadFile = originals.uploadFile;
    },
  };
}

async function chooseIssueFile(
  fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> },
  root: HTMLElement,
  page: NewslettersPage,
  fileName = 'issue.pdf',
): Promise<void> {
  const file = new File(['%PDF'], fileName, { type: 'application/pdf' });
  page.pendingFile = file;
  page.fileLabel.set(fileName);
  const input = root.querySelector<HTMLInputElement>('#gssc-newsletter-issue-file');
  if (input) {
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: {
        0: file,
        length: 1,
        item: (index: number) => (index === 0 ? file : null),
      },
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  fixture.detectChanges();
  await fixture.whenStable();
}

/** Flush async Save (create + upload) beyond a single whenStable. */
async function settleEditorSave(
  fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> },
  page: NewslettersPage,
  expectCuid: string,
): Promise<void> {
  for (let i = 0; i < 20; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
    await Promise.resolve();
    if (page.selectedCuid() === expectCuid) return;
  }
}

function fieldControl(root: HTMLElement, controlId: string): HTMLInputElement {
  return root.querySelector<HTMLInputElement>(`#${controlId}`)!;
}

async function typeField(
  fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> },
  root: HTMLElement,
  controlId: string,
  value: string,
): Promise<void> {
  const input = fieldControl(root, controlId);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  fixture.detectChanges();
  await fixture.whenStable();
}

// @relation(GSSC-MLLR-351, scope=range_start, role=Test)
test('GSSC-MLLR-351 Semantic', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    expect(textContent(root, '.gssc-newsletters-page__title')).toBe('Newsletters');
    expect(root.querySelector('.gssc-newsletters-catalog')).not.toBeNull();
    expect(root.querySelector('.gssc-newsletters-new')).not.toBeNull();
    expect(root.querySelector('gssc-editor')).not.toBeNull();
    expect(root.querySelector('#gssc-newsletter-volume')).not.toBeNull();
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-351, scope=range_end, role=Test)

// @relation(GSSC-MLLR-352, scope=range_start, role=Test)
test('GSSC-MLLR-352 Syntactic', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    const page = root.querySelector('.gssc-newsletters-page')!;
    expect(page.classList.contains('flex')).toBe(true);
    expect(page.classList.contains('flex-col')).toBe(true);
    const catalog = root.querySelector('.gssc-newsletters-catalog')!;
    const editor = root.querySelector('.gssc-newsletters-editor')!;
    expect(catalog.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-352, scope=range_end, role=Test)

// @relation(GSSC-MLLR-353, scope=range_start, role=Test)
test('GSSC-MLLR-353 Lexical', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    const title = root.querySelector('.gssc-newsletters-page__title')!;
    expect(title.classList.contains('font-sans')).toBe(true);
    expect(title.classList.contains('text-gssc-dark-green')).toBe(true);
    const lede = root.querySelector('.gssc-newsletters-page__lede')!;
    expect(lede.classList.contains('font-sans')).toBe(true);
    expect(lede.classList.contains('text-gssc-dark-green')).toBe(true);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-353, scope=range_end, role=Test)

// @relation(GSSC-MLLR-354, scope=range_start, role=Test)
test('GSSC-MLLR-354 Semantic', async () => {
  const { root, fixture, page, restore } = await setupNewsletters();
  try {
    expect(textContent(root, '.gssc-newsletters-catalog__entry')).toContain('Vol. 42');
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(page.selectedCuid()).toBe('nl_1');
    expect(fieldControl(root, 'gssc-newsletter-volume').value).toBe('42');
    expect(page.fileLabel()).toContain('Current issue file');
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-354, scope=range_end, role=Test)

// @relation(GSSC-MLLR-355, scope=range_start, role=Test)
test('GSSC-MLLR-355 Syntactic', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    const list = root.querySelector('.gssc-newsletters-catalog__list')!;
    expect(list.classList.contains('flex')).toBe(true);
    expect(list.classList.contains('flex-col')).toBe(true);
    expect(root.querySelector('.gssc-newsletters-catalog__entry')!.classList.contains('w-full')).toBe(
      true,
    );
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-355, scope=range_end, role=Test)

// @relation(GSSC-MLLR-356, scope=range_start, role=Test)
test('GSSC-MLLR-356 Lexical', async () => {
  const { root, fixture, restore } = await setupNewsletters();
  try {
    const entry = root.querySelector('.gssc-newsletters-catalog__entry')!;
    expect(entry.classList.contains('text-gssc-dark-green')).toBe(true);
    entry.dispatchEvent(new Event('click'));
    // click handler is async; use button click
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(
      root.querySelector('.gssc-newsletters-catalog__entry')!.classList.contains('bg-gssc-light-green'),
    ).toBe(true);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-356, scope=range_end, role=Test)

// @relation(GSSC-MLLR-357, scope=range_start, role=Test)
test('GSSC-MLLR-357 Semantic', async () => {
  const { root, fixture, page, restore } = await setupNewsletters();
  try {
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-new')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(page.selectedCuid()).toBeNull();
    expect(fieldControl(root, 'gssc-newsletter-volume').value).toBe('');
    expect(page.fileLabel()).toBe('No file chosen');
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-357, scope=range_end, role=Test)

// @relation(GSSC-MLLR-358, scope=range_start, role=Test)
test('GSSC-MLLR-358 Syntactic', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    const actions = root.querySelector('.gssc-newsletters-catalog-actions')!;
    const editor = root.querySelector('.gssc-newsletters-editor')!;
    expect(actions.querySelector('.gssc-newsletters-new')).not.toBeNull();
    expect(actions.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-358, scope=range_end, role=Test)

// @relation(GSSC-MLLR-359, scope=range_start, role=Test)
test('GSSC-MLLR-359 Lexical', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    const control = root.querySelector('.gssc-newsletters-new')!;
    expect(control.classList.contains('font-sans')).toBe(true);
    expect(control.classList.contains('text-gssc-dark-green')).toBe(true);
    expect(control.classList.contains('bg-gssc-light-green')).toBe(true);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-359, scope=range_end, role=Test)

// @relation(GSSC-MLLR-360, scope=range_start, role=Test)
test('GSSC-MLLR-360 Semantic', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    expect(root.querySelector('gssc-editor .gssc-editor')).not.toBeNull();
    expect(root.querySelector('#gssc-newsletter-volume')).not.toBeNull();
    expect(root.querySelector('#gssc-newsletter-number')).not.toBeNull();
    expect(root.querySelector('#gssc-newsletter-month')).not.toBeNull();
    expect(root.querySelector('#gssc-newsletter-year')).not.toBeNull();
    expect(root.querySelector('#gssc-newsletter-issue-file')).not.toBeNull();
    expect(root.querySelector('#gssc-newsletter-keywords')).not.toBeNull();
    expect(root.querySelector('.gssc-editor__save')).not.toBeNull();
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-360, scope=range_end, role=Test)

// @relation(GSSC-MLLR-361, scope=range_start, role=Test)
test('GSSC-MLLR-361 Syntactic', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    const editor = root.querySelector('.gssc-newsletters-editor')!;
    expect(editor.classList.contains('w-full')).toBe(true);
    expect(root.querySelector('.gssc-editor__fields')!.classList.contains('flex-col')).toBe(true);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-361, scope=range_end, role=Test)

// @relation(GSSC-MLLR-362, scope=range_start, role=Test)
test('GSSC-MLLR-362 Lexical', async () => {
  const { root, restore } = await setupNewsletters();
  try {
    expect(root.querySelectorAll('gssc-form-text-field').length).toBe(5);
    expect(root.querySelector('.gssc-form-text-field')).not.toBeNull();
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-362, scope=range_end, role=Test)

// @relation(GSSC-MLLR-363, scope=range_start, role=Test)
test('GSSC-MLLR-363 Semantic', async () => {
  const { root, restore } = await setupNewsletters({
    viewer: { cuid: 'user_2', isAdmin: false, isNewsletterEditor: false },
  });
  try {
    expect(textContent(root, '.gssc-newsletters-unauthorized')).toContain('unavailable');
    expect(root.querySelector('gssc-editor')).toBeNull();
    expect(root.querySelector('.gssc-newsletters-new')).toBeNull();
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-363, scope=range_end, role=Test)

// @relation(GSSC-MLLR-364, scope=range_start, role=Test)
test('GSSC-MLLR-364 Syntactic', async () => {
  const { root, restore } = await setupNewsletters({
    viewer: { cuid: 'user_2', isAdmin: false, isNewsletterEditor: false },
  });
  try {
    expect(root.querySelector('.gssc-newsletters-page .gssc-newsletters-unauthorized')).not.toBeNull();
    expect(root.querySelector('.gssc-newsletters-catalog')).toBeNull();
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-364, scope=range_end, role=Test)

// @relation(GSSC-MLLR-365, scope=range_start, role=Test)
test('GSSC-MLLR-365 Lexical', async () => {
  const { root, restore } = await setupNewsletters({
    viewer: { cuid: 'user_2', isAdmin: false, isNewsletterEditor: false },
  });
  try {
    const notice = root.querySelector('.gssc-newsletters-unauthorized')!;
    expect(notice.classList.contains('font-sans')).toBe(true);
    expect(notice.classList.contains('text-gssc-dark-red')).toBe(true);
    expect(notice.classList.contains('bg-gssc-light-red')).toBe(true);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-365, scope=range_end, role=Test)

// @relation(GSSC-MLLR-366, scope=range_start, role=Test)
test('GSSC-MLLR-366 Newsletters Authentication', async () => {
  const newslettersRoute = routes.find((route) => route.path === 'newsletters');
  expect(newslettersRoute).toBeDefined();
  expect(newslettersRoute?.canActivate).toBeDefined();
  expect(newslettersRoute?.canActivate?.length).toBeGreaterThan(0);

  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({
    providers: [provideRouter(routes), MemberSession],
  }).compileComponents();
  const router = TestBed.inject(Router);
  const session = TestBed.inject(MemberSession);
  session.loggedIn.set(false);
  session.ready.set(true);
  await router.navigateByUrl('/newsletters');
  expect(router.url.startsWith('/login')).toBe(true);
});
// @relation(GSSC-MLLR-366, scope=range_end, role=Test)

// @relation(GSSC-MLLR-367, scope=range_start, role=Test)
test('GSSC-MLLR-367 Newsletter Editor Authorization', async () => {
  const editor = await setupNewsletters({
    viewer: { cuid: 'ed', isAdmin: false, isNewsletterEditor: true },
  });
  const admin = await setupNewsletters({
    viewer: { cuid: 'ad', isAdmin: true, isNewsletterEditor: false },
  });
  try {
    expect(editor.page.canEdit()).toBe(true);
    expect(editor.root.querySelector('gssc-editor')).not.toBeNull();
    expect(admin.page.canEdit()).toBe(true);
    expect(admin.root.querySelector('gssc-editor')).not.toBeNull();
  } finally {
    editor.restore();
    admin.restore();
  }
});
// @relation(GSSC-MLLR-367, scope=range_end, role=Test)

// @relation(GSSC-MLLR-368, scope=range_start, role=Test)
test('GSSC-MLLR-368 Newsletter Creation Persist', async () => {
  const { root, fixture, page, createdBodies, uploaded, removed, restore } = await setupNewsletters({
    list: [],
  });
  try {
    await typeField(fixture, root, 'gssc-newsletter-volume', '7');
    await typeField(fixture, root, 'gssc-newsletter-number', '1');
    await typeField(fixture, root, 'gssc-newsletter-month', '5');
    await typeField(fixture, root, 'gssc-newsletter-year', '2025');
    await chooseIssueFile(fixture, root, page, 'file_new.pdf');
    await typeField(fixture, root, 'gssc-newsletter-keywords', 'alpha, beta');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    await settleEditorSave(fixture, page, 'nl_new');
    expect(createdBodies.length).toBe(1);
    expect(createdBodies[0]).toEqual({
      volume: 7,
      number: 1,
      month: 5,
      year: 2025,
      filePath: 'pending',
      keywords: ['alpha', 'beta'],
    });
    expect(uploaded).toEqual([{ cuid: 'nl_new', fileName: 'file_new.pdf' }]);
    expect(page.selectedCuid()).toBe('nl_new');
    expect(removed).toEqual([]);

    page.beginCreate();
    fixture.detectChanges();
    await fixture.whenStable();
    newslettersApi.uploadFile = (async (file, newsletterCuid) => {
      uploaded.push({ cuid: newsletterCuid, fileName: file.name });
      return { data: null, error: { status: 500, value: 'upload failed' } };
    }) as typeof newslettersApi.uploadFile;
    await typeField(fixture, root, 'gssc-newsletter-volume', '8');
    await typeField(fixture, root, 'gssc-newsletter-number', '2');
    await typeField(fixture, root, 'gssc-newsletter-month', '6');
    await typeField(fixture, root, 'gssc-newsletter-year', '2025');
    await chooseIssueFile(fixture, root, page, 'broken.pdf');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    for (
      let i = 0;
      i < 20 && (removed.length === 0 || page.saveError() == null);
      i++
    ) {
      fixture.detectChanges();
      await fixture.whenStable();
      await Promise.resolve();
    }
    expect(createdBodies).toHaveLength(2);
    expect(createdBodies[1]).toMatchObject({ filePath: 'pending' });
    expect(removed).toEqual(['nl_new']);
    expect(page.selectedCuid()).toBeNull();
    expect(page.saveError()).toContain('Issue file could not be uploaded.');
    expect(page.entries().some((entry) => entry.filePath === 'pending')).toBe(false);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-368, scope=range_end, role=Test)

// @relation(GSSC-MLLR-369, scope=range_start, role=Test)
test('GSSC-MLLR-369 Newsletter Publication Persist', async () => {
  const { root, fixture, page, createdBodies, uploaded, restore } = await setupNewsletters({
    list: [],
  });
  try {
    await typeField(fixture, root, 'gssc-newsletter-volume', '1');
    await typeField(fixture, root, 'gssc-newsletter-number', '1');
    await typeField(fixture, root, 'gssc-newsletter-month', '1');
    await typeField(fixture, root, 'gssc-newsletter-year', '2026');
    await chooseIssueFile(fixture, root, page, 'file_pub.pdf');
    await typeField(fixture, root, 'gssc-newsletter-keywords', '');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    await settleEditorSave(fixture, page, 'nl_new');
    // Successful create + upload is the public-catalog persist (no draft flag).
    expect(createdBodies[0]).toMatchObject({ filePath: 'pending', keywords: [] });
    expect(uploaded).toEqual([{ cuid: 'nl_new', fileName: 'file_pub.pdf' }]);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-369, scope=range_end, role=Test)

// @relation(GSSC-MLLR-370, scope=range_start, role=Test)
test('GSSC-MLLR-370 Newsletter Modification Persist', async () => {
  const { root, fixture, patched, restore } = await setupNewsletters();
  try {
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await typeField(fixture, root, 'gssc-newsletter-volume', '99');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(patched.length).toBe(1);
    expect(patched[0]?.cuid).toBe('nl_1');
    expect(patched[0]?.body).toMatchObject({ volume: 99, filePath: 'file_abc' });
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-370, scope=range_end, role=Test)

// @relation(GSSC-MLLR-371, scope=range_start, role=Test)
test('GSSC-MLLR-371 Newsletter Catalog Load', async () => {
  const { root, page, restore } = await setupNewsletters({
    list: [sampleEntry, { ...sampleEntry, cuid: 'nl_2', volume: 41, number: 2 }],
  });
  try {
    expect(page.entries().length).toBe(2);
    expect(root.querySelectorAll('.gssc-newsletters-catalog__entry').length).toBe(2);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-371, scope=range_end, role=Test)

// @relation(GSSC-MLLR-372, scope=range_start, role=Test)
test('GSSC-MLLR-372 Newsletter Editor Cancel', async () => {
  const { root, fixture, patched, restore } = await setupNewsletters();
  try {
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await typeField(fixture, root, 'gssc-newsletter-volume', '11');
    root.querySelector<HTMLButtonElement>('.gssc-editor__cancel')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fieldControl(root, 'gssc-newsletter-volume').value).toBe('42');
    expect(patched.length).toBe(0);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-372, scope=range_end, role=Test)

// @relation(GSSC-MLLR-373, scope=range_start, role=Test)
test('GSSC-MLLR-373 Newsletter Catalog Selection Load', async () => {
  const { root, fixture, page, restore } = await setupNewsletters();
  try {
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fieldControl(root, 'gssc-newsletter-volume').value).toBe('42');
    expect(fieldControl(root, 'gssc-newsletter-number').value).toBe('3');
    expect(fieldControl(root, 'gssc-newsletter-month').value).toBe('11');
    expect(fieldControl(root, 'gssc-newsletter-year').value).toBe('2026');
    expect(page.fileLabel()).toContain('Current issue file');
    expect(root.querySelector('#gssc-newsletter-issue-file')).not.toBeNull();
    expect(fieldControl(root, 'gssc-newsletter-keywords').value).toBe('geology, newsletter');
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-373, scope=range_end, role=Test)

// @relation(GSSC-MLLR-693, scope=range_start, role=Test)
test('GSSC-MLLR-693 Newsletter Issue File chosen or stored name', async () => {
  // Chosen file presents that file name.
  {
    const { root, fixture, page, restore } = await setupNewsletters({ list: [] });
    try {
      await chooseIssueFile(fixture, root, page, 'chosen-issue.pdf');
      fixture.detectChanges();
      expect(page.fileLabel()).toBe('chosen-issue.pdf');
      expect(root.querySelector('.gssc-newsletters-issue-file__name')!.textContent).toContain(
        'chosen-issue.pdf',
      );
    } finally {
      restore();
    }
  }

  // Stored issue file presents an on-file indication.
  {
    const { root, fixture, page, restore } = await setupNewsletters();
    try {
      root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(page.fileLabel()).toContain('Current issue file');
      expect(root.querySelector('.gssc-newsletters-issue-file__name')!.textContent).toContain(
        'Current issue file',
      );
    } finally {
      restore();
    }
  }
});
// @relation(GSSC-MLLR-693, scope=range_end, role=Test)

// @relation(GSSC-MLLR-694, scope=range_start, role=Test)
test('GSSC-MLLR-694 Newsletter Issue File field-stack order and width', async () => {
  const { root, restore } = await setupNewsletters({ list: [] });
  try {
    const fields = root.querySelector('.gssc-editor__fields')!;
    const volume = fields.querySelector('#gssc-newsletter-volume')!.closest('gssc-form-text-field')!;
    const number = fields.querySelector('#gssc-newsletter-number')!.closest('gssc-form-text-field')!;
    const month = fields.querySelector('#gssc-newsletter-month')!.closest('gssc-form-text-field')!;
    const year = fields.querySelector('#gssc-newsletter-year')!.closest('gssc-form-text-field')!;
    const issueFile = fields.querySelector('.gssc-newsletters-issue-file')!;
    const keywords = fields.querySelector('#gssc-newsletter-keywords')!.closest(
      'gssc-form-text-field',
    )!;

    expect(volume.compareDocumentPosition(number) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(number.compareDocumentPosition(month) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(month.compareDocumentPosition(year) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(year.compareDocumentPosition(issueFile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      issueFile.compareDocumentPosition(keywords) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(fields.classList.contains('w-full')).toBe(true);
    expect(issueFile.classList.contains('gssc-field')).toBe(true);
    expect(issueFile.classList.contains('min-w-0')).toBe(true);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-694, scope=range_end, role=Test)

// @relation(GSSC-MLLR-695, scope=range_start, role=Test)
test('GSSC-MLLR-695 Newsletter Issue File valid and invalid theme', async () => {
  const { root, fixture, page, restore } = await setupNewsletters({ list: [] });
  try {
    const issueFile = root.querySelector<HTMLElement>('.gssc-newsletters-issue-file')!;
    const label = root.querySelector<HTMLElement>('.gssc-newsletters-issue-file__label')!;
    const choose = root.querySelector<HTMLElement>('.gssc-newsletters-issue-file__choose')!;
    const name = root.querySelector<HTMLElement>('.gssc-newsletters-issue-file__name')!;

    // Valid state theme.
    expect(issueFile.classList.contains('font-sans')).toBe(true);
    expect(issueFile.classList.contains('border-gssc-dark-green')).toBe(true);
    expect(label.classList.contains('text-gssc-dark-green')).toBe(true);
    expect(choose.classList.contains('bg-gssc-light-green')).toBe(true);
    expect(name.classList.contains('text-gssc-dark-brown')).toBe(true);

    // Invalid state theme.
    await typeField(fixture, root, 'gssc-newsletter-volume', '1');
    await typeField(fixture, root, 'gssc-newsletter-number', '1');
    await typeField(fixture, root, 'gssc-newsletter-month', '1');
    await typeField(fixture, root, 'gssc-newsletter-year', '2026');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(page.fieldInvalid('issueFile')).toBe(true);
    expect(issueFile.classList.contains('border-gssc-dark-red')).toBe(true);
    expect(issueFile.classList.contains('bg-gssc-light-red')).toBe(true);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-695, scope=range_end, role=Test)

// @relation(GSSC-MLLR-696, scope=range_start, role=Test)
test('GSSC-MLLR-696 Newsletter Issue File upload on edit Save', async () => {
  const { root, fixture, page, uploaded, restore } = await setupNewsletters();
  try {
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await chooseIssueFile(fixture, root, page, 'replacement.pdf');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    for (let i = 0; i < 20 && uploaded.length === 0; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await Promise.resolve();
    }
    expect(uploaded).toEqual([{ cuid: 'nl_1', fileName: 'replacement.pdf' }]);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-696, scope=range_end, role=Test)

// @relation(GSSC-MLLR-706, scope=range_start, role=Test)
test('GSSC-MLLR-706 Newsletter Editor marks each failing field and omits create or modify', async () => {
  const { root, fixture, page, patched, createdBodies, restore } = await setupNewsletters();
  try {
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    await typeField(fixture, root, 'gssc-newsletter-volume', 'Vol');
    await typeField(fixture, root, 'gssc-newsletter-number', 'No');
    await typeField(fixture, root, 'gssc-newsletter-month', 'Jan');
    await typeField(fixture, root, 'gssc-newsletter-year', 'Year');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(patched.length).toBe(0);
    expect(createdBodies.length).toBe(0);
    expect(page.fieldInvalid('volume')).toBe(true);
    expect(page.fieldInvalid('number')).toBe(true);
    expect(page.fieldInvalid('month')).toBe(true);
    expect(page.fieldInvalid('year')).toBe(true);
    expect(page.fieldInvalid('keywords')).toBe(false);

    page.beginCreate();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    await typeField(fixture, root, 'gssc-newsletter-volume', '1');
    await typeField(fixture, root, 'gssc-newsletter-number', '1');
    await typeField(fixture, root, 'gssc-newsletter-month', '1');
    await typeField(fixture, root, 'gssc-newsletter-year', '2026');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(createdBodies.length).toBe(0);
    expect(patched.length).toBe(0);
    expect(page.fieldInvalid('issueFile')).toBe(true);
    expect(page.fieldInvalid('volume')).toBe(false);
    expect(page.fieldInvalid('number')).toBe(false);
    expect(page.fieldInvalid('month')).toBe(false);
    expect(page.fieldInvalid('year')).toBe(false);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-706, scope=range_end, role=Test)

// @relation(GSSC-MLLR-707, scope=range_start, role=Test)
test('GSSC-MLLR-707 invalid Newsletter Editor fields use dark-red border and light-red background', async () => {
  const { root, fixture, restore } = await setupNewsletters();
  try {
    root.querySelector<HTMLButtonElement>('.gssc-newsletters-catalog__entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    await typeField(fixture, root, 'gssc-newsletter-month', 'Jan');
    root.querySelector<HTMLButtonElement>('.gssc-editor__save')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const monthField = root.querySelector('#gssc-newsletter-month')!.closest(
      '.gssc-form-text-field',
    )!;
    const volumeField = root.querySelector('#gssc-newsletter-volume')!.closest(
      '.gssc-form-text-field',
    )!;
    expect(monthField.classList.contains('border-gssc-dark-red')).toBe(true);
    expect(monthField.classList.contains('bg-gssc-light-red')).toBe(true);
    expect(volumeField.classList.contains('border-gssc-dark-red')).toBe(false);
    expect(volumeField.classList.contains('bg-gssc-light-red')).toBe(false);

    await typeField(fixture, root, 'gssc-newsletter-month', '11');
    fixture.detectChanges();
    expect(monthField.classList.contains('border-gssc-dark-red')).toBe(false);
    expect(monthField.classList.contains('bg-gssc-light-red')).toBe(false);
  } finally {
    restore();
  }
});
// @relation(GSSC-MLLR-707, scope=range_end, role=Test)

test('newsletters-api helpers', () => {
  expect(newsletterLabel(sampleEntry)).toBe('Vol. 42 No. 3 · 11/2026');
  expect(parseKeywordsInput(' a, b , ,c ')).toEqual(['a', 'b', 'c']);
  expect(formatKeywordsInput(['a', 'b'])).toBe('a, b');
  expect(parseRequiredInteger('12')).toBe(12);
  expect(parseRequiredInteger('x')).toBeNull();
});
