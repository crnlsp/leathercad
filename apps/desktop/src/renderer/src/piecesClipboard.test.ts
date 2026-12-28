import { approxEq } from '@leathercad/core';
import { emptyDocument, partSelectionOf, selectionOf } from '@leathercad/document';
import { evaluate, type Project, type ResolvedFeature } from '@leathercad/domain';
import { PathOps, type Path } from '@leathercad/geometry';
import { InvalidProjectFileError } from '@leathercad/persist';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { historyText } from './historyText.js';
import {
  copyNotice,
  copySelection,
  duplicateSelection,
  pasteClipboard,
  pasteCommand,
} from './piecesClipboard.js';
import { bagWithMirroredBack, fixture } from './projects.fixture.js';

const english = createI18n('en');

/** Ids no project already holds. */
function ids(): () => string {
  let n = 0;
  return () => `pasted-${String((n += 1))}`;
}

const pocketOf = (project: Project) => project.parts.find((p) => p.name === 'Card pocket')!;

describe('copying and pasting pieces between projects (8.8b)', () => {
  it("pastes the bifold's card pocket into a new project as it was, moved, its stitching its own", () => {
    const wallet = fixture('bifold-wallet');
    const pocket = pocketOf(wallet);
    const copied = copySelection(wallet, partSelectionOf([pocket.id]))!;
    const { command, partIds } = pasteCommand(copied.clipboard, ids(), { x: 400, y: 300 });

    const next = command.apply(emptyDocument('new')).project;

    // Every feature drawn as in the wallet, moved by one offset.
    const before = evaluate(wallet).parts.find((p) => p.part.id === pocket.id)!.features;
    const after = evaluate(next).parts.find((p) => p.part.id === partIds[0])!.features;
    expect(after.map((f) => f.ok)).toEqual(before.map(() => true));
    const box = (f: ResolvedFeature) => (f.ok ? PathOps.bbox(f.path) : null)!;
    const moved = before.map((f, i) => {
      const [was, now] = [box(f), box(after[i]!)];
      return {
        x: now.minX - was.minX,
        y: now.minY - was.minY,
        w: now.maxX - now.minX - (was.maxX - was.minX),
      };
    });
    for (const m of moved) {
      expect(approxEq(m.x, moved[0]!.x) && approxEq(m.y, moved[0]!.y) && approxEq(m.w, 0)).toBe(
        true,
      );
    }
    const holes = (list: typeof before) => list.find((f) => f.ok && f.holes !== undefined);
    const [h0, h1] = [holes(before), holes(after)];
    expect(h1?.ok === true && h0?.ok === true && h1.holes!.count).toBe(
      h0?.ok === true && h0.holes!.count,
    );

    // Its stitch holes follow its own stitch line, and nothing names the wallet.
    const pasted = next.parts[0]!;
    const text = JSON.stringify(pasted);
    const named = new Set<string>();
    JSON.stringify(pasted, (key, value: unknown) => {
      if (['id', 'sourceId', 'featureId', 'foldId', 'holeSetId'].includes(key))
        named.add(String(value));
      return value;
    });
    const walletIds = [
      wallet.id,
      ...wallet.parts.flatMap((p) => [p.id, ...p.features.map((f) => f.id)]),
    ];
    expect(walletIds.filter((id) => named.has(id))).toEqual([]);
    expect(text).not.toContain(wallet.name);
  });

  it('copies the pieces a selection is in when it holds an outline, which stands for its piece', () => {
    const wallet = fixture('bifold-wallet');
    const pocket = pocketOf(wallet);

    const copied = copySelection(wallet, selectionOf(pocket.features.map((f) => f.id)))!;

    expect(copied.clipboard).toMatchObject({ kind: 'pieces', count: 1 });
  });

  it('copies nothing when nothing is selected', () => {
    expect(copySelection(fixture('bifold-wallet'), selectionOf([]))).toBeNull();
  });

  it('carries the card holder’s seams when both its pieces are copied', () => {
    const holder = fixture('card-holder');
    const copied = copySelection(holder, partSelectionOf(holder.parts.map((p) => p.id)))!;

    const next = pasteCommand(copied.clipboard, ids(), null).command.apply(emptyDocument('new'));

    expect(next.project.seams).toHaveLength(holder.seams!.length);
  });

  it('refuses a clipboard that is not a copy, by the file’s error', () => {
    expect(() =>
      pasteCommand({ kind: 'pieces', text: '{"parts":[{}]}', count: 1 }, ids(), null),
    ).toThrow(InvalidProjectFileError);
  });

  it('says nothing when the copy brings everything as it was', () => {
    const wallet = fixture('bifold-wallet');
    const copied = copySelection(wallet, partSelectionOf([pocketOf(wallet).id]))!;

    expect(copyNotice(copied, english, 'copy')).toBeNull();
  });

  it('names what will paste frozen and what will be left out, before it is pasted', () => {
    const copied = {
      clipboard: { kind: 'pieces', text: '', count: 1 } as const,
      frozen: [
        { featureName: 'Outline mirrored', partName: 'Left' },
        { featureName: 'Stitch line mirrored', partName: 'Left' },
      ],
      dropped: [{ featureName: 'Gap', partName: 'Left' }],
      unsewn: [],
    };

    expect(copyNotice(copied, english, 'copy')).toBe(
      'Outline mirrored in Left and Stitch line mirrored in Left follow pieces you did not copy, ' +
        'so they will paste as the shapes they are now. Gap in Left points at a piece you did ' +
        'not copy, so it will be left out.',
    );
  });

  it('says of a duplicate what its copies, already made, came without', () => {
    const copied = {
      clipboard: { kind: 'pieces', text: '', count: 1 } as const,
      frozen: [{ featureName: 'Outline mirrored', partName: 'Left' }],
      dropped: [
        { featureName: 'Gap', partName: 'Left' },
        { featureName: 'Slot', partName: 'Left' },
      ],
      unsewn: [],
    };

    expect(copyNotice(copied, english, 'duplicate')).toBe(
      'Outline mirrored in Left follows a piece you did not duplicate, so its copy is the shape ' +
        'it was. Gap in Left and Slot in Left point at pieces you did not duplicate, so they were ' +
        'left out of the copies.',
    );
  });

  it('names each seam left out by its pieces, alike ones together', () => {
    const copied = {
      clipboard: { kind: 'pieces', text: '', count: 2 } as const,
      frozen: [],
      dropped: [],
      unsewn: [
        { aPartName: 'Gusset', bPartName: 'Back' },
        { aPartName: 'Pocket', bPartName: 'Pocket' },
        { aPartName: 'Gusset', bPartName: 'Back' },
      ],
    };

    expect(copyNotice(copied, english, 'copy')).toBe(
      '2 seams on Gusset and Back will be left out: they are sewn to corners the copy does not ' +
        'have. The seam on Pocket will be left out: it is sewn to a corner the copy does not have.',
    );
    expect(copyNotice(copied, english, 'duplicate')).toBe(
      '2 seams on Gusset and Back were left out: they were sewn to corners the copy does not ' +
        'have. The seam on Pocket was left out: it was sewn to a corner the copy does not have.',
    );
  });

  it('names a paste for Undo by how many pieces it brought', () => {
    expect(historyText({ action: 'paste', count: 1 }, english.t)).toBe('Paste piece');
    expect(historyText({ action: 'paste', count: 3 }, english.t)).toBe('Paste 3 pieces');
  });
});

describe('duplicating any set of pieces (8.8b)', () => {
  const subsets = <T>(items: readonly T[]): T[][] =>
    Array.from({ length: 2 ** items.length - 1 }, (_, i) =>
      items.filter((_, bit) => ((i + 1) >> bit) & 1),
    );

  for (const name of [
    'bifold-wallet',
    'long-wallet',
    'passport-cover',
    'card-holder',
    'watch-strap',
    'belt',
    'sheath',
    'bag',
    'key-fob',
    'coaster',
  ]) {
    it(`leaves no dangling reference and keeps the seams between them (${name})`, () => {
      const project = fixture(name);
      for (const chosen of subsets(project.parts.slice(0, 5))) {
        const chosenIds = new Set(chosen.map((p) => p.id));
        const made = duplicateSelection(project, partSelectionOf([...chosenIds]), ids())!;
        const next = made.command.apply({ ...emptyDocument('x'), project }).project;

        expect(next.parts).toHaveLength(project.parts.length + chosen.length);
        expect(next.parts.slice(0, project.parts.length)).toEqual(project.parts);
        expect(made.copies.ids.size).toBe(chosen.length);

        // Every id a feature or seam names is a feature that exists.
        const features = new Set(next.parts.flatMap((p) => p.features.map((f) => f.id)));
        const named: string[] = [];
        JSON.stringify(next.parts.slice(project.parts.length), (key, value: unknown) => {
          if (['sourceId', 'featureId', 'foldId', 'holeSetId'].includes(key))
            named.push(String(value));
          return value;
        });
        for (const seam of next.seams ?? []) named.push(seam.a.holeSetId, seam.b.holeSetId);
        expect(named.filter((id) => !features.has(id))).toEqual([]);

        // Seams between chosen pieces come twice; any other is not copied.
        const holeSetsOf = (ps: typeof chosen) =>
          new Set(ps.flatMap((p) => p.features.map((f) => f.id)));
        const inside = holeSetsOf(chosen);
        const between = (project.seams ?? []).filter(
          (s) => inside.has(s.a.holeSetId) && inside.has(s.b.holeSetId),
        );
        expect(next.seams ?? []).toHaveLength((project.seams ?? []).length + between.length);
      }
    });
  }

  it('undoes as a duplicate, named by how many pieces it made, in one step', () => {
    const holder = fixture('card-holder');
    const made = duplicateSelection(holder, partSelectionOf(holder.parts.map((p) => p.id)), ids())!;

    expect(made.command.label).toEqual({ action: 'duplicate-pieces', count: holder.parts.length });
    expect(historyText({ action: 'duplicate-pieces', count: 1 }, english.t)).toBe(
      'Duplicate piece',
    );
    expect(historyText({ action: 'duplicate-pieces', count: 3 }, english.t)).toBe(
      'Duplicate 3 pieces',
    );
  });

  it('hands back what Copy would lose, so a frozen mirror is told of', () => {
    const wallet = fixture('bifold-wallet');
    const selection = partSelectionOf([pocketOf(wallet).id]);

    const made = duplicateSelection(wallet, selection, ids())!;
    const copied = copySelection(wallet, selection)!;

    expect(made.copied.frozen).toEqual(copied.frozen);
    expect(made.copied.dropped).toEqual(copied.dropped);
    expect(copyNotice(made.copied, english, 'duplicate')).toBe(
      copyNotice(copied, english, 'duplicate'),
    );
  });

  it('keeps a fitted gusset’s length when its seam cannot come, and says the seam did not (9.24a)', () => {
    const bag = bagWithMirroredBack();
    const made = duplicateSelection(bag, partSelectionOf(['back', 'strip']), ids())!;
    const next = made.command.apply({ project: bag }).project;

    const long = (partId: string) => {
      const part = evaluate(next).parts.find((p) => p.part.id === partId)!;
      const { minX, maxX } = PathOps.bbox((part.features[0] as { path: Path }).path)!;
      return maxX - minX;
    };
    expect(long('strip')).toBeCloseTo(352.9292, 4);
    expect(long([...made.copies.ids][1]!)).toBeCloseTo(352.9292, 4);
    expect(next.seams).toEqual(bag.seams);
    expect(copyNotice(made.copied, english, 'duplicate')).toBe(
      'Outline mirrored in Front mirrored follows a piece you did not duplicate, so its copy is ' +
        'the shape it was. The seam on Gusset and Front mirrored was left out: it was sewn to a ' +
        'corner the copy does not have.',
    );
  });

  it('puts several duplicated pieces a step on from where they are, seams and all (8.8b)', () => {
    const holder = fixture('card-holder');
    const all = partSelectionOf(holder.parts.map((p) => p.id));
    const step = { x: 0, y: -15 };
    const made = duplicateSelection(holder, all, ids(), step)!;
    const next = made.command.apply({ ...emptyDocument('x'), project: holder }).project;

    const bottom = (project: Project, id: string) =>
      PathOps.bbox(
        evaluate(project)
          .parts.find((p) => p.part.id === id)!
          .features.flatMap((f) => (f.ok ? [f.path] : []))[0]!,
      )!;
    holder.parts.forEach((part, i) => {
      const [was, now] = [bottom(holder, part.id), bottom(next, [...made.copies.ids][i]!)];
      expect(approxEq(now.minX, was.minX) && approxEq(now.minY, was.minY - 15)).toBe(true);
    });
  });

  it('does nothing for a selection in no piece', () => {
    expect(duplicateSelection(fixture('coaster'), selectionOf([]), ids())).toBeNull();
  });
});

describe('copying and pasting features into a piece (8.8b-4)', () => {
  const lining = (project: Project) => project.parts.find((p) => p.name === 'Lining')!;
  const slot = (project: Project) => lining(project).features.find((f) => f.name === 'Cut-out')!;

  it('copies features picked in one piece as features', () => {
    const wallet = fixture('bifold-wallet');
    const copied = copySelection(wallet, selectionOf([slot(wallet).id]))!;
    expect(copied.clipboard).toMatchObject({ kind: 'features', count: 1 });
  });

  it('copies features picked across pieces as their pieces', () => {
    const wallet = fixture('bifold-wallet');
    const pocket = pocketOf(wallet);
    const copied = copySelection(wallet, selectionOf([slot(wallet).id, pocket.features[1]!.id]))!;
    expect(copied.clipboard).toMatchObject({ kind: 'pieces', count: 2 });
  });

  it("pastes the lining's slot into the card pocket, centred where it is pasted", () => {
    const wallet = fixture('bifold-wallet');
    const copied = copySelection(wallet, selectionOf([slot(wallet).id]))!;
    const pocket = pocketOf(wallet);

    const pasted = pasteClipboard(copied.clipboard, ids(), { x: 40, y: 20 }, pocket.id)!;
    const next = pasted.command.apply({ ...emptyDocument('x'), project: wallet }).project;

    const added = next.parts.find((p) => p.id === pocket.id)!.features.at(-1)!;
    expect(pasted.copies).toEqual({ kind: 'features', ids: new Set([added.id]) });
    const drawn = evaluate(next)
      .parts.flatMap((p) => p.features)
      .find((f) => f.feature.id === added.id)!;
    const box = drawn.ok ? PathOps.bbox(drawn.path)! : null;
    expect(box && approxEq((box.minX + box.maxX) / 2, 40)).toBe(true);
  });

  it('pastes features into no piece as nothing, for the app to say so', () => {
    const wallet = fixture('bifold-wallet');
    const copied = copySelection(wallet, selectionOf([slot(wallet).id]))!;
    expect(pasteClipboard(copied.clipboard, ids(), null, undefined)).toBeNull();
  });

  it('duplicates a slot into its own lining, on top of it, one undo step named for features', () => {
    const wallet = fixture('bifold-wallet');
    const made = duplicateSelection(wallet, selectionOf([slot(wallet).id]), ids())!;
    const next = made.command.apply({ ...emptyDocument('x'), project: wallet }).project;

    expect(made.command.label).toEqual({ action: 'duplicate-features', count: 1 });
    expect(lining(next).features).toHaveLength(lining(wallet).features.length + 1);
    expect(historyText({ action: 'duplicate-features', count: 2 }, english.t)).toBe(
      'Duplicate 2 features',
    );
    expect(historyText({ action: 'paste-features', count: 1 }, english.t)).toBe('Paste feature');
  });

  it('says of a stitch line copied without its outline that it pastes as drawn', () => {
    const wallet = fixture('bifold-wallet');
    const pocket = pocketOf(wallet);
    const stitch = pocket.features.find((f) => f.kind === 'stitch-line')!;
    const holes = pocket.features.find((f) => f.kind === 'stitch-hole-set')!;
    // The pocket's stitch line is drawn; its holes follow it, so alone they cannot come.
    expect(copyNotice(copySelection(wallet, selectionOf([holes.id]))!, english, 'copy')).toBe(
      'Stitch holes in Card pocket needs something you did not copy and has no shape of its ' +
        'own, so it will be left out.',
    );
    expect(
      copyNotice(copySelection(wallet, selectionOf([stitch.id, holes.id]))!, english, 'copy'),
    ).toBeNull();
  });

  it('names a feature frozen because what it follows stays behind', () => {
    const wallet = fixture('bifold-wallet');
    const outer = wallet.parts.find((p) => p.name === 'Outer')!;
    const stitch = outer.features.find((f) => f.kind === 'stitch-line')!;
    expect(copyNotice(copySelection(wallet, selectionOf([stitch.id]))!, english, 'duplicate')).toBe(
      'Stitch line in Outer follows something you did not duplicate, so its copy is the shape it was.',
    );
  });
});
