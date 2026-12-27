import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { Project } from '@leathercad/domain';

import { loadProject } from '../src/lcp.js';

/** The card holder kept in `fixtures/projects/`. */
export const cardHolder = (): Project =>
  loadProject(
    readFileSync(resolve(import.meta.dirname, '../../../fixtures/projects/card-holder.lcp')),
  ).project;
