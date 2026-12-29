import {
  DocumentStore,
  addFeature,
  addHardwareHole,
  addPart,
  emptyDocument,
  mirrorFeatures,
  rectShape,
  rectanglePart,
  setCountedElsewhere,
} from '@leathercad/document';
import { findFeature, type HardwareHole } from '@leathercad/domain';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../../shared/i18n.js';
import { I18nProvider } from '../i18n.js';
import { FeatureEditor } from './index.js';

/** A snap 12 mm in from the flap's right edge (9.24a), as a file holds one. */
const PLACED: HardwareHole = {
  ...{ id: 'placed', name: 'Snap 4 mm', visible: true, locked: false },
  kind: 'hardware-hole',
  hardwareType: 'snap',
  source: {
    kind: 'derived',
    sourceId: 'outline',
    op: {
      ...{ type: 'from-edge', radiusMm: 2, edge: 0, insetMm: 12 },
      along: { from: 'middle', offsetMm: 0 },
    },
  },
};

/** The test ids of what Properties shows of a hole, and whether each box is ticked. */
function shown(store: DocumentStore, id: string) {
  const feature = findFeature(store.getState().document.project, id)!.feature;
  const html = renderToStaticMarkup(
    createElement(
      I18nProvider,
      { value: createI18n('en') },
      createElement(FeatureEditor, {
        store,
        feature,
        irons: [],
        hardware: { items: [], onItems: () => {}, nextId: () => 'id' },
      }),
    ),
  );
  return {
    fields: [...html.matchAll(/data-testid="([^"]*)"/g)].map((match) => match[1]),
    ticked: /<input[^>]*type="checkbox"[^>]*checked/.test(html),
    diameter: />Diameter<.*?<input[^>]* value="([^"]*)"/.exec(html)?.[1],
  };
}

describe('what Properties asks of a hole’s hardware', () => {
  it('is the same of a hole placed from an edge as of one put by hand (9.24a, 9.38)', () => {
    const store = new DocumentStore(emptyDocument('doc'));
    store.dispatch(
      addPart(rectanglePart('flap', 'outline', 'Flap', rectShape({ x: 0, y: 0 }, 100, 60))),
    );
    store.dispatch(addFeature('flap', PLACED));
    store.dispatch(addHardwareHole('flap', 'free', { x: 20, y: 30 }, 2, 'snap'));
    const axis = { origin: { x: 50, y: 0 }, angleRad: Math.PI / 2 };
    store.dispatch(mirrorFeatures(['placed'], ['pair'], axis));

    const asked = ['hardware-hole-type', 'fastener-name', 'counted-elsewhere'];
    for (const id of ['free', 'placed']) {
      expect(shown(store, id).fields, id).toEqual(expect.arrayContaining(asked));
      expect(shown(store, id).ticked, id).toBe(false);
      store.dispatch(setCountedElsewhere(id, true));
      expect(shown(store, id).ticked, id).toBe(true);
    }
    // How big it is as well, which its circle asks of the free one.
    expect(shown(store, 'placed').diameter).toBe('4');
    // A mirrored one reads its original's.
    for (const field of asked) expect(shown(store, 'pair').fields).not.toContain(field);
    expect(shown(store, 'pair').fields).toContain('hardware-reading-counted');
  });

  it('offers to keep hardware only once it covers its hole, as a file may not say (9.3b)', () => {
    const store = new DocumentStore(emptyDocument('doc'));
    store.dispatch(
      addPart(rectanglePart('flap', 'outline', 'Flap', rectShape({ x: 0, y: 0 }, 100, 60))),
    );
    for (const [id, widthMm] of [
      ['covered', 9],
      ['falls', 3],
    ] as const) {
      store.dispatch(addFeature('flap', { ...PLACED, id, fastener: { name: 'Snap', widthMm } }));
    }
    expect(shown(store, 'covered').fields).toContain('keep-hardware');
    expect(shown(store, 'falls').fields).toContain('fastener-waiting');
    expect(shown(store, 'falls').fields).not.toContain('keep-hardware');
  });
});
