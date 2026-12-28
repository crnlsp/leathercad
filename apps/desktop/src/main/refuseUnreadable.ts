import type { Stats } from 'node:fs';

import { RESOURCE_LIMITS } from '@leathercad/core';

import { REFUSAL } from '../shared/refusals.js';

/**
 * Refuses, before it is read, what is no project whatever is in it: a folder,
 * and a file larger than a project may be. The system would refuse a folder,
 * or a file over 2 GiB, in its own English (1.8's QA, L18).
 */
export function refuseUnreadable(found: Pick<Stats, 'isDirectory' | 'size'>): void {
  if (found.isDirectory()) throw new Error(REFUSAL.folder);
  if (found.size > RESOURCE_LIMITS.archiveBytes) throw new Error(REFUSAL.tooLarge);
}
