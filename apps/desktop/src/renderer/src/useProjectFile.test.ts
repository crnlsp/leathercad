import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  DocumentStore,
  addPart,
  emptyDocument,
  rectShape,
  rectanglePart,
  setProjectName,
  translateFeatures,
} from '@leathercad/document';
import {
  InvalidProjectFileError,
  loadProject,
  UnsavableProjectError,
  type MigrationNote,
} from '@leathercad/persist';
import type { PlatformHost, ProjectSave } from '@leathercad/platform';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { createI18n, type Translate } from '../../shared/i18n.js';
import { openedText } from './openedText.js';
import {
  OpenElsewhereError,
  ProjectTabs,
  changedOutside,
  isDirty,
  newTab,
  outsideAnswered,
  projectNameOf,
} from './projectTabs.js';
import type { Unopened } from './unopened.js';
import { useProjectFile, type OverAnswer } from './useProjectFile.js';

/** A project saved without a name is named after its file (8.12): which part of the path. */
describe('the name a file gives a project', () => {
  it('is the file’s name without its extension, on either platform’s paths', () => {
    expect(projectNameOf('/home/m/Portfel.lcp')).toBe('Portfel');
    expect(projectNameOf('C:\\Wzory\\Pasek v1.2.LCP')).toBe('Pasek v1.2');
  });

  it('keeps every other dot: "Wallet v1.2" is a name', () => {
    expect(projectNameOf('/p/Wallet v1.2.lcp')).toBe('Wallet v1.2');
  });
});

/** A saved tab of one 100 × 50 mm panel, and what its saves write. */
function setup(answer: OverAnswer = 'cancel') {
  const store = new DocumentStore(
    setProjectName('Wallet').apply(
      addPart(rectanglePart('part-1', 'feat-1', 'Panel', rectShape({ x: 0, y: 0 }, 100, 50))).apply(
        emptyDocument('proj'),
      ),
    ),
  );
  const tab = newTab('tab-1', store);
  tab.file = { path: '/p/Wallet.lcp', error: null };
  const tabs = new ProjectTabs(tab);
  const writes: Uint8Array[] = [];
  const told: MigrationNote[] = [];
  const unopened: Unopened[] = [];
  /** Where each save went; and the disk: how long each write takes, and another program's change. */
  const paths: string[] = [];
  const renames: [string, string][] = [];
  const disk: {
    slow: Promise<void>[];
    slowRename: Promise<void>;
    changed: boolean;
    choose: string | null;
  } = {
    slow: [],
    slowRename: Promise.resolve(),
    changed: false,
    choose: '/p/Wallet.pdf',
  };
  const asked: string[] = [];
  const host = {
    writeFile: (_path: string, data: Uint8Array) => {
      writes.push(data);
      return Promise.resolve();
    },
    writeProject: async (path: string, data: Uint8Array, over: boolean): Promise<ProjectSave> => {
      const slow = disk.slow.shift();
      if (slow !== undefined) await slow;
      if (disk.changed && !over) return 'changed';
      disk.changed = false;
      writes.push(data);
      paths.push(path);
      return 'saved';
    },
    renameProjectFile: async (path: string, name: string) => {
      renames.push([path, name]);
      await disk.slowRename;
      return { kind: 'renamed', path: path.replace(/[^/]+$/, `${name}.lcp`) };
    },
    readFile: (path: string) => Promise.resolve(new Uint8Array(readFileSync(path))),
    noteRecentFile: () => Promise.resolve(),
    showSaveDialog: () => Promise.resolve(disk.choose),
    openInExternalViewer: () => Promise.reject(new Error('No application knows how to open it')),
  } as unknown as PlatformHost;
  let file: ReturnType<typeof useProjectFile> | undefined;
  function Probe() {
    file = useProjectFile(
      tabs,
      () => host,
      '0.0.0',
      () => tab,
      () => emptyDocument('blank'),
      ((key: string) => key) as Translate,
      () => undefined,
      (files) => unopened.push(...files),
      () => undefined,
      (_project, notes) => told.push(...notes),
      (about) => {
        asked.push(about.id);
        return Promise.resolve(answer);
      },
    );
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return {
    store,
    tab,
    tabs,
    writes,
    paths,
    renames,
    disk,
    asked,
    told,
    unopened,
    save: () => file!.save(tab),
    saveAs: (each = tab) => file!.save(each, true),
    file: () => file!,
    open: file!.openPath,
    savePdf: () => file!.savePdfShown(new Uint8Array(1)),
  };
}

/** A PDF on disk is an export that worked, whether or not anything here can show it. */
describe('exporting a PDF that no app opens', () => {
  it('is written, not failed', async () => {
    const { tab, writes, savePdf } = setup();
    await savePdf();
    expect(writes).toHaveLength(1);
    expect(tab.file.error).toBeNull();
  });
});

/** Ctrl+S during a drag writes the document from before it (Q36). */
describe('saving while a gesture is under way', () => {
  it('writes the document as it was before the drag, and leaves the tab unsaved with the drag', async () => {
    const { store, tab, writes, save } = setup();
    const before = store.getState().document;

    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 40, y: 0 }));
    const preview = store.getState().document;

    expect(await save()).toBe(true);

    expect(writes).toHaveLength(1);
    expect(loadProject(writes[0]!).project).toEqual(before.project);
    expect(loadProject(writes[0]!).project).not.toEqual(preview.project);
    // What is on disk is `before`: the tab is saved as of that, so once the
    // drag commits the project is unsaved, and a cancelled drag leaves it clean.
    expect(tab.savedDocument).toBe(before);
    store.commit();
    expect(isDirty(tab)).toBe(true);
  });
});

/** What is on disk is the maker's work too, whichever tab or program wrote it (QA3). */
describe('saving over what someone else may need', () => {
  const names = (writes: readonly Uint8Array[]): string[] =>
    writes.map((each) => loadProject(each).project.name);

  it('writes overlapping saves in the order they were asked, the newest last', async () => {
    const { store, tab, disk, writes, save } = setup();
    let land = (): void => undefined;
    disk.slow.push(new Promise((resolve) => (land = resolve)));
    const first = save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    store.dispatch(setProjectName('Wallet, wider'));
    const second = save();
    await new Promise((resolve) => setTimeout(resolve, 20));
    land();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(names(writes)).toEqual(['Wallet', 'Wallet, wider']);
    expect(isDirty(tab)).toBe(false);
  });

  it('refuses a file another tab holds, and writes nothing', async () => {
    const { tabs, paths, disk, saveAs } = setup();
    const other = newTab('tab-2', new DocumentStore(emptyDocument('other')));
    other.savedDocument = null;
    tabs.add(other);
    disk.choose = '/p/Wallet.lcp';
    expect(await saveAs(other)).toBe(false);
    expect(paths).toEqual([]);
    expect(other.file.error).toBeInstanceOf(OpenElsewhereError);
    expect(isDirty(other)).toBe(true);
  });

  it('refuses a file another tab is being saved to at that moment', async () => {
    const { tabs, paths, disk, saveAs } = setup();
    const pair = ['tab-2', 'tab-3'].map((id) =>
      newTab(id, new DocumentStore(emptyDocument(`of ${id}`))),
    );
    for (const each of pair) tabs.add(each);
    disk.choose = '/p/Belt.lcp';
    expect(await Promise.all(pair.map((each) => saveAs(each)))).toEqual([true, false]);
    expect(paths).toEqual(['/p/Belt.lcp']);
  });

  it('gives a project its new file’s name only once that file is written', async () => {
    const { store, tab, writes, disk, saveAs } = setup();
    store.dispatch(setProjectName(''));
    const unnamed = store.getState().document;
    disk.choose = '/p/Strap v2.lcp';
    disk.slow = [Promise.reject(new Error('read-only'))];
    expect(await saveAs()).toBe(false);
    // Named after a file that was never written, it would take that name to the one it has.
    expect(store.getState().document).toBe(unnamed);
    expect(tab.file.path).toBe('/p/Wallet.lcp');

    expect(await saveAs()).toBe(true);
    expect(tab.file.path).toBe('/p/Strap v2.lcp');
    expect(store.getState().document.project.name).toBe('Strap v2');
    expect(loadProject(writes[0]!).project.name).toBe('Strap v2');
    expect(isDirty(tab)).toBe(false);
  });

  it('keeps an edit made while the first save was being written unsaved, and names the project', async () => {
    const { store, tab, writes, disk, saveAs } = setup();
    store.dispatch(setProjectName(''));
    disk.choose = '/p/Strap.lcp';
    let land = (): void => undefined;
    disk.slow = [new Promise((resolve) => (land = resolve))];
    const saving = saveAs();
    await vi.waitFor(() => expect(disk.slow).toHaveLength(0));
    store.dispatch(translateFeatures(['feat-1'], { x: 40, y: 0 }));
    land();
    expect(await saving).toBe(true);
    expect(store.getState().document.project.name).toBe('Strap');
    expect(loadProject(writes[0]!).project.name).toBe('Strap');
    expect(isDirty(tab)).toBe(true);
  });

  it('renames a file only after a save under way elsewhere, which may be to that name', async () => {
    const { tab, tabs, renames, disk, file, saveAs } = setup();
    const other = newTab('tab-2', new DocumentStore(emptyDocument('other')));
    tabs.open(other);
    disk.choose = '/p/Strap.lcp';
    let land = (): void => undefined;
    disk.slow = [new Promise((resolve) => (land = resolve))];
    const saving = saveAs(other);
    await vi.waitFor(() => expect(disk.slow).toHaveLength(0));
    const renaming = file().renameFile(tab, '/p/Wallet.lcp', 'Strap');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(renames).toEqual([]);
    land();
    await saving;
    await renaming;
    expect(renames).toEqual([['/p/Wallet.lcp', 'Strap']]);
  });

  it('refuses to save to a name a rename under way gives another project', async () => {
    const { tab, tabs, writes, disk, file, saveAs } = setup();
    const other = newTab('tab-2', new DocumentStore(emptyDocument('other')));
    tabs.open(other);
    disk.choose = '/p/Strap.lcp';
    let land = (): void => undefined;
    disk.slowRename = new Promise((resolve) => (land = resolve));
    const renaming = file().renameFile(tab, '/p/Wallet.lcp', 'Strap');
    const saving = saveAs(other);
    await new Promise((resolve) => setTimeout(resolve, 0));
    land();
    await renaming;
    expect(await saving).toBe(false);
    expect(tab.file.path).toBe('/p/Strap.lcp');
    expect(other.file.error).toBeInstanceOf(OpenElsewhereError);
    expect(writes).toEqual([]);
  });

  it('asks before replacing another program’s version, and on Cancel writes nothing', async () => {
    const { store, tab, paths, disk, asked, save } = setup('cancel');
    store.dispatch(setProjectName('Mine'));
    disk.changed = true;
    expect(await save()).toBe(false);
    expect(asked).toEqual(['tab-1']);
    expect(paths).toEqual([]);
    expect(isDirty(tab)).toBe(true);
    expect(tab.file.error).toBeNull();
  });

  it('replaces it when told to', async () => {
    const { tab, paths, disk, save } = setup('over');
    disk.changed = true;
    expect(await save()).toBe(true);
    expect(paths).toEqual(['/p/Wallet.lcp']);
    expect(isDirty(tab)).toBe(false);
  });

  it('or saves elsewhere, and leaves it be', async () => {
    const { tab, paths, disk, save } = setup('elsewhere');
    disk.changed = true;
    disk.choose = '/p/Wallet mine.lcp';
    expect(await save()).toBe(true);
    expect(paths).toEqual(['/p/Wallet mine.lcp']);
    expect(tab.file.path).toBe('/p/Wallet mine.lcp');
  });

  it('asks nothing after Keep mine: that was the answer', async () => {
    const { tab, disk, paths, asked, save } = setup();
    disk.changed = true;
    changedOutside(tab, 'changed');
    outsideAnswered(tab);
    expect(await save()).toBe(true);
    expect(asked).toEqual([]);
    expect(paths).toEqual(['/p/Wallet.lcp']);
  });
});

/** QA2, F2: a project the format cannot hold is never written, and never said to be saved. */
describe('saving a project its file could not hold', () => {
  it('writes nothing, says why, and leaves the tab unsaved', async () => {
    const { store, tab, writes, save } = setup();
    store.dispatch(translateFeatures(['feat-1'], { x: 200_000, y: 0 }));

    expect(await save()).toBe(false);

    expect(writes).toEqual([]);
    expect(tab.file.error).toBeInstanceOf(UnsavableProjectError);
    expect(isDirty(tab)).toBe(true);
  });
});

/** 1.8's QA, L13: a refusal was said in the tab in front, and the next file opened over it. */
describe('opening a file that is refused', () => {
  const path = resolve(import.meta.dirname, 'useProjectFile.test.ts');

  it('is told with its path, and is no error of the project in front', async () => {
    const { tab, tabs, unopened, open } = setup();
    await open(path);
    expect(unopened).toEqual([{ path, error: expect.any(InvalidProjectFileError) }]);
    expect(tab.file).toEqual({ path: '/p/Wallet.lcp', error: null });
    expect(tabs.tabs).toHaveLength(1);
  });
});

/** A piece takes its folds' thickness on open, and where two disagreed the maker hears (9.1a, E1). */
describe('opening a file from before pieces had a thickness', () => {
  const format = (name: string) =>
    resolve(import.meta.dirname, `../../../../../fixtures/format/${name}.lcp`);

  it('tells the maker which piece’s folds disagreed', async () => {
    const { told, open } = setup();
    await open(format('v17-fold-thickness'));
    expect(told).toEqual([
      {
        kind: 'fold-thickness-differed',
        partId: 'part-differ',
        partName: 'Inner',
        saidMm: [0.8, 1.6],
        keptMm: 1.6,
      },
    ]);
  });

  it('says nothing when there was nothing to choose', async () => {
    const { told, open } = setup();
    await open(format('v17'));
    expect(told).toEqual([]);
  });

  it('is said in the interface’s words, naming the piece, the project and each thickness', () => {
    const note = {
      kind: 'fold-thickness-differed',
      partId: 'part-differ',
      partName: 'Inner',
      saidMm: [0.8, 1.6],
      keptMm: 1.6,
    } as const;
    const { project } = emptyDocument('p', 'Wallet');
    expect(openedText(project, [note], createI18n('en'))).toEqual([
      'Inner in Wallet was saved with folds of different thicknesses: 0.80 mm and 1.60 mm. ' +
        'A piece now has one thickness, so it kept the largest, 1.60 mm.',
    ]);
  });
});

/** The paper a new project starts on (9.32): the maker's, unless what it is made from is theirs too. */
describe('the paper of a new project', () => {
  const LETTER = { paper: 'Letter', orientation: 'landscape' } as const;
  const template = new Uint8Array(
    readFileSync(resolve(import.meta.dirname, '../../../../../fixtures/projects/card-holder.lcp')),
  );

  /** A window with nothing open, whose maker starts projects on Letter, landscape. */
  function starting() {
    const tabs = new ProjectTabs();
    const host = {
      readTemplate: () => Promise.resolve(template),
      templateUsed: () => Promise.resolve(),
    } as unknown as PlatformHost;
    let file: ReturnType<typeof useProjectFile> | undefined;
    function Probe() {
      file = useProjectFile(
        tabs,
        () => host,
        '0.0.0',
        (document, untitled) => newTab('tab', new DocumentStore(document), untitled),
        () => emptyDocument('fresh', '', LETTER),
        ((key: string) => key) as Translate,
        () => undefined,
        () => undefined,
        () => undefined,
        () => undefined,
        () => Promise.resolve('cancel'),
      );
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    return { file: file!, made: () => tabs.active! };
  }
  const settingsOf = (tab: ReturnType<typeof newTab>) =>
    tab.store.getState().document.project.settings;

  it('is the maker’s for a blank one, and for one made from an SVG’s pieces', () => {
    const blank = starting();
    blank.file.newProject();
    expect(settingsOf(blank.made())).toMatchObject(LETTER);

    const imported = starting();
    imported.file.newWith(
      addPart(rectanglePart('part-1', 'feat-1', 'Panel', rectShape({ x: 0, y: 0 }, 100, 50))),
    );
    expect(settingsOf(imported.made())).toMatchObject(LETTER);
  });

  it('is the maker’s for one from a template that ships, which opens untitled and unchanged', async () => {
    const { file, made } = starting();
    await file.newFromTemplate('builtin:card-holder');
    expect(settingsOf(made())).toEqual({ ...loadProject(template).project.settings, ...LETTER });
    expect(made().file.path).toBeNull();
    expect(isDirty(made())).toBe(false);
    expect(made().store.getState().canUndo).toBe(false);
    // Only the paper: the pieces are the template's.
    expect(made().store.getState().document.project.parts).toEqual(
      loadProject(template).project.parts,
    );
  });

  it('is the template’s own for one the maker saved, whatever it is called', async () => {
    for (const id of ['mine:Wallet', 'mine:builtin:card-holder']) {
      const { file, made } = starting();
      await file.newFromTemplate(id);
      expect(settingsOf(made())).toEqual(loadProject(template).project.settings);
    }
  });
});
