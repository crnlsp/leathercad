import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { Command } from '@leathercad/document';
import type { Feature, Project } from '@leathercad/domain';
import { loadProject } from '@leathercad/persist';

/** The sample wallet, as Help opens it: Outer, Lining, and a Card pocket cut twice. */
export function sample(...commands: Command[]): Project {
  return commands.reduce((document, command) => command.apply(document), {
    project: fixture('bifold-wallet'),
  }).project;
}

/** A feature that has to be there. */
export function feature(project: Project, id: string): Feature {
  const found = project.parts.flatMap((part) => part.features).find((f) => f.id === id);
  if (found === undefined) throw new Error(`No feature ${id}.`);
  return found;
}

/** A project kept in `fixtures/projects/`. */
export function fixture(name: string): Project {
  const file = resolve(import.meta.dirname, `../../../../../fixtures/projects/${name}.lcp`);
  return loadProject(new Uint8Array(readFileSync(file))).project;
}
