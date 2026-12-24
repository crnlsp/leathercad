import type { Project, Seam } from './feature.js';
import { asDrawn, isOpened } from './foldOpening.js';
import { isFitted } from './gussetFit.js';

/**
 * The project as it was drawn: every outline without its fold's allowance, and
 * no gusset fitted to its seam. What an edit works on, since it is the drawing
 * an edit changes.
 */
export function projectAsDrawn(project: Project): Project {
  const opened = project.parts.some((part) => part.features.some(isOpened));
  const fitted = project.seams?.some(isFitted) === true;
  if (!opened && !fitted) return project;
  return {
    ...project,
    parts: opened
      ? project.parts.map((part) =>
          part.features.some(isOpened)
            ? { ...part, features: part.features.map((f) => (isOpened(f) ? asDrawn(f) : f)) }
            : part,
        )
      : project.parts,
    ...(fitted ? { seams: project.seams?.map(unfitted) ?? [] } : {}),
  };
}

/** A seam whose gusset is cut as it is drawn, and still says how it is joined. */
export function unfitted(seam: Seam): Seam {
  if (!isFitted(seam)) return seam;
  const { fit: _, ...gusset } = seam.gusset;
  return { ...seam, gusset };
}
