import {
  findFeature,
  seamChangeRefusal,
  seamStructureProblems,
  type Problem,
  type Project,
  type Seam,
  type SeamSide,
} from '@leathercad/domain';

import { command, type Command } from './document.js';
import { removeGussetFitRefusal } from './gussetFit.js';

export function addSeam(seam: Seam): Command {
  return namedSeamCommand(seam, 'add-seam', (document) => {
    const project = { ...document.project, seams: [...(document.project.seams ?? []), seam] };
    return seamStructureProblems(project).length === 0 ? { ...document, project } : document;
  });
}

/**
 * Replace only a known seam, retaining fields a newer writer may have added;
 * its marks are the edit's, so an edit without them unmarks the seam. What it
 * says of its gusset is kept unless that side is now another piece (9.1c).
 */
export function setSeam(seam: Seam): Command {
  return namedSeamCommand(seam, 'edit-seam', (document) => {
    const old = document.project.seams?.find((s) => s.id === seam.id);
    if (old === undefined) return document;
    const side = (before: SeamSide, after: SeamSide): SeamSide => ({
      ...before,
      ...after,
      stretch: {
        ...Object.fromEntries(
          Object.entries(before.stretch).filter(
            ([key]) => !['kind', 'anchor', 'toward', 'fromAnchor', 'toAnchor'].includes(key),
          ),
        ),
        ...after.stretch,
      },
    });
    // Marks are this build's own field: absent from the edit means none (9.13).
    const { marks: _, ...kept } = old;
    const edited = { ...kept, ...seam, a: side(old.a, seam.a), b: side(old.b, seam.b) };
    const stays = gussetStays(document.project, old, edited);
    // Its fit goes with it, which a locked outline refuses as unsewing does (S7).
    if (!stays && removeGussetFitRefusal(document.project, seam.id) !== null) return document;
    const next = stays ? edited : withoutGusset(edited);
    if (JSON.stringify(old) === JSON.stringify(next)) return document;
    const project = {
      ...document.project,
      seams: (document.project.seams ?? []).map((s) => (s.id === seam.id ? next : s)),
    };
    return seamChangeRefusal(document.project, project) === null
      ? { ...document, project }
      : document;
  });
}

/** Whether the side said to be a gusset is still the piece it was said of. */
function gussetStays(project: Project, before: Seam, after: Seam): boolean {
  if (before.gusset === undefined || after.gusset === undefined) return true;
  const pieceOf = (seam: Seam, side: 'a' | 'b') =>
    findFeature(project, seam[side].holeSetId)?.part.id;
  return pieceOf(before, before.gusset.side) === pieceOf(after, after.gusset.side);
}

function withoutGusset({ gusset: _, ...seam }: Seam): Seam {
  return seam;
}

/**
 * Why a seam cannot be taken off, or null. Only one its gusset is fitted to can
 * refuse: the gusset goes back as it was drawn, which a locked one does not (S7).
 */
export function removeSeamRefusal(project: Project, id: string): Problem | null {
  return removeGussetFitRefusal(project, id);
}

export function removeSeam(id: string): Command {
  return command({ action: 'remove-seam' }, (document) => {
    const seams = document.project.seams;
    if (!seams?.some((s) => s.id === id)) return document;
    if (removeSeamRefusal(document.project, id) !== null) return document;
    return {
      ...document,
      project: { ...document.project, seams: seams.filter((s) => s.id !== id) },
    };
  });
}

function namedSeamCommand(
  seam: Seam,
  action: 'add-seam' | 'edit-seam',
  apply: Command['apply'],
): Command {
  return {
    ...command({ action }, apply),
    labelFor: (document) => {
      const name = (side: SeamSide) =>
        document.project.parts.find((p) => p.features.some((f) => f.id === side.holeSetId))?.name ??
        '';
      return { action, name: name(seam.a), otherName: name(seam.b) };
    },
  };
}
