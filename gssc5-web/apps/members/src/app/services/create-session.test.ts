import { TestBed } from '@angular/core/testing';
import { AnnouncementsApiToken, AnnouncementsEditorPage } from '../pages/announcements-editor/announcements-editor';
import { KvsEditorPage } from '../pages/kvs-editor/kvs-editor';
import { NewslettersPage } from '../pages/newsletters/newsletters';
import { PageSectionEditorPage } from '../pages/page-section-editor/page-section-editor';
import { PublicationsPage } from '../pages/publications/publications';
import { ResearchToolsPage } from '../pages/research-tools/research-tools';
import { TemplatesPage } from '../pages/templates/templates';
import { kvsApi } from './kvs-api';
import { memberSessionApi } from './member-session';
import { newslettersApi } from './newsletters-api';
import { publicationsApi } from './publications-api';
import { researchToolsApi } from './research-tools-api';
import {
  SECTION_CREATE,
  SECTION_DELETE_BY_CUID,
  SECTION_GET_BY_CUID,
  SECTION_PATCH_BY_CUID,
  SECTIONS_LIST,
  SECTIONS_LIST_TEMPLATES,
} from './sections-api';
import { templatesApi } from './templates-api';

const emptyList = async () => ({ data: [] as unknown[], error: null });

function expectSession(id: string, catalog: string): void {
  expect(id).toMatch(new RegExp(`^${catalog}:new:[0-9a-f-]{36}$`));
}

async function pair<T>(create: () => Promise<T>, read: (page: T) => string): Promise<void> {
  const first = read(await create());
  const second = read(await create());
  expectSession(first, first.slice(0, first.indexOf(':new:')));
  expectSession(second, second.slice(0, second.indexOf(':new:')));
  expect(first).not.toBe(second);
}

// @relation(GSSC-MLLR-782, scope=range_start, role=Test)
test('GSSC-MLLR-782 Per-Instance Create Session', async () => {
  const originals = {
    publications: publicationsApi.list,
    tools: researchToolsApi.list,
    kvs: kvsApi.list,
    templates: templatesApi.list,
    newsletters: newslettersApi.list,
    challenge: memberSessionApi.challenge,
  };
  publicationsApi.list = emptyList as typeof publicationsApi.list;
  researchToolsApi.list = emptyList as typeof researchToolsApi.list;
  kvsApi.list = emptyList as typeof kvsApi.list;
  templatesApi.list = emptyList as typeof templatesApi.list;
  newslettersApi.list = emptyList as typeof newslettersApi.list;
  memberSessionApi.challenge = (async () => ({
    data: { status: 'invalid' as const },
    error: null,
    response: new Response(null, { status: 200 }),
    status: 200,
    headers: new Headers(),
  })) as typeof memberSessionApi.challenge;

  const sectionProviders = [
    { provide: SECTIONS_LIST, useValue: async () => [] },
    { provide: SECTION_GET_BY_CUID, useValue: async () => null },
    { provide: SECTION_PATCH_BY_CUID, useValue: async () => ({ ok: false, forbidden: true }) },
    { provide: SECTION_CREATE, useValue: async () => ({ ok: false, forbidden: true }) },
    { provide: SECTION_DELETE_BY_CUID, useValue: async () => ({ ok: false, forbidden: true }) },
    { provide: SECTIONS_LIST_TEMPLATES, useValue: async () => [] },
  ];

  try {
    await pair(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({ imports: [PublicationsPage] }).compileComponents();
      const fixture = TestBed.createComponent(PublicationsPage);
      fixture.detectChanges();
      fixture.componentInstance.isCreating.set(true);
      return fixture.componentInstance.resourceId();
    }, (id) => id);
    await pair(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({ imports: [ResearchToolsPage] }).compileComponents();
      const fixture = TestBed.createComponent(ResearchToolsPage);
      fixture.detectChanges();
      fixture.componentInstance.isCreating.set(true);
      return fixture.componentInstance.resourceId();
    }, (id) => id);
    await pair(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({ imports: [KvsEditorPage] }).compileComponents();
      const fixture = TestBed.createComponent(KvsEditorPage);
      fixture.detectChanges();
      fixture.componentInstance.isCreating.set(true);
      return fixture.componentInstance.resourceId();
    }, (id) => id);
    await pair(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({ imports: [TemplatesPage] }).compileComponents();
      const fixture = TestBed.createComponent(TemplatesPage);
      fixture.detectChanges();
      fixture.componentInstance.isCreating.set(true);
      return fixture.componentInstance.resourceId();
    }, (id) => id);
    await pair(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({ imports: [NewslettersPage] }).compileComponents();
      const fixture = TestBed.createComponent(NewslettersPage);
      fixture.detectChanges();
      await fixture.whenStable();
      return fixture.componentInstance.resourceId();
    }, (id) => id);
    await pair(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [PageSectionEditorPage],
        providers: sectionProviders,
      }).compileComponents();
      const fixture = TestBed.createComponent(PageSectionEditorPage);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.componentInstance.startCreate();
      return fixture.componentInstance.editorResourceId();
    }, (id) => id);
    await pair(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [AnnouncementsEditorPage],
        providers: [
          {
            provide: AnnouncementsApiToken,
            useValue: {
              list: async () => [],
              get: async () => null,
              create: async () => ({ ok: false, status: 500 }),
              update: async () => ({ ok: false, status: 500 }),
              remove: async () => ({ ok: false, status: 500 }),
              listTemplates: async () => [],
              getTemplate: async () => null,
            },
          },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(AnnouncementsEditorPage);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      fixture.nativeElement
        .querySelector('.gssc-announcement-catalog__create')
        .click();
      fixture.detectChanges();
      return fixture.nativeElement
        .querySelector('.gssc-editor')
        .getAttribute('data-resource-id') as string;
    }, (id) => id);
  } finally {
    publicationsApi.list = originals.publications;
    researchToolsApi.list = originals.tools;
    kvsApi.list = originals.kvs;
    templatesApi.list = originals.templates;
    newslettersApi.list = originals.newsletters;
    memberSessionApi.challenge = originals.challenge;
  }
});
// @relation(GSSC-MLLR-782, scope=range_end, role=Test)
