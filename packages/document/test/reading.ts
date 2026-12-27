import { evaluate, type Feature, type FeatureId, type Project } from '@leathercad/domain';
import { PathOps, type Path, type Rect } from '@leathercad/geometry';

import type { Command, Document } from '../src/document.js';
import type { DocumentStore } from '../src/store.js';

/** What a document holds once commands have run on it: how its tests act and look. */

/** The document after each command, in turn. */
export const run = (document: Document, ...commands: Command[]): Document =>
  commands.reduce((next, command) => command.apply(next), document);

/** Every feature a store's document holds, piece by piece. */
export const featuresOf = (store: DocumentStore): Feature[] =>
  store.getState().document.project.parts.flatMap((part) => part.features);

/** A feature as stored, or undefined once it is gone. */
export const featureIn = (project: Project, id: FeatureId): Feature | undefined =>
  project.parts.flatMap((part) => part.features).find((feature) => feature.id === id);

/** What a feature draws. One that does not resolve fails here, saying why. */
export function pathOf(project: Project, id: FeatureId): Path {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((each) => each.feature.id === id);
  if (entry?.ok !== true) throw new Error(`${id} did not resolve: ${JSON.stringify(entry)}`);
  return entry.path;
}

/** The box round what a feature draws. */
export function boxOf(project: Project, id: FeatureId): Rect {
  const box = PathOps.bbox(pathOf(project, id));
  if (box === null) throw new Error(`${id} draws nothing`);
  return box;
}
