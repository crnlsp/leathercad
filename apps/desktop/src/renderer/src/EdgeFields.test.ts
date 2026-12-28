import {
  DocumentStore,
  addCutOut,
  addHardwareHole,
  addPart,
  distancesFrom,
  emptyDocument,
  mirrorFeatures,
  placeFeatures,
  placeHardwareFromEdge,
  rectShape,
  rectanglePart,
  setDerivation,
  setFeatureLocked,
  setShape,
  type HoleFromEdge,
} from '@leathercad/document';
import { findFeature, type HardwareHole } from '@leathercad/domain';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import type { Units } from '../../shared/lengths.js';
import { PositionFields } from './ArrangePanel.js';
import { I18nProvider } from './i18n.js';

const at = (x: number, y: number) => ({ x, y });

/** A 100 × 60 flap with a snap 12 mm from its right side and 5 mm under its middle. */
function flap(): DocumentStore {
  const store = new DocumentStore(emptyDocument('doc'));
  store.dispatch(addPart(rectanglePart('flap', 'outline', 'Flap', rectShape(at(0, 0), 100, 60))));
  store.dispatch(addHardwareHole('flap', 'snap', at(88, 25), 2, 'snap'));
  return store;
}

/** *Position*, as it stands: its fields by name, its selects' words, and its last action. */
function position(store: DocumentStore, id = 'snap', units?: Units) {
  const { project } = store.getState().document;
  const hole = findFeature(project, id)!.feature as HardwareHole;
  const html = renderToStaticMarkup(
    createElement(
      I18nProvider,
      { value: createI18n('en', undefined, units) },
      createElement(PositionFields, { store, project, ids: [id], hole }),
    ),
  );
  const action = /<button[^>]*data-testid="keep-from-edge"[^>]*>([^<]*)</.exec(html);
  return {
    fields: Object.fromEntries(
      [...html.matchAll(/<label[^>]*>(.*?)<\/label>/g)]
        .filter(([, field]) => field!.includes('<input'))
        .map(([, field]) => [/>([^<]+)</.exec(field!)?.[1], / value="([^"]*)"/.exec(field!)?.[1]]),
    ),
    choices: Object.fromEntries(
      [...html.matchAll(/data-testid="(edge[^"]*)"[^>]* data-value="([^"]*)"/g)].map(
        ([, name, value]) => [name, value],
      ),
    ),
    action: action?.[1],
    refused: action?.[0].includes('aria-disabled="true"') === true,
    html,
  };
}

describe('*Position* of a hole for hardware (9.24b)', () => {
  it('offers to keep a hole from an edge, and then asks its distances', () => {
    const store = flap();
    expect(position(store)).toMatchObject({ choices: {}, action: 'Keep from an edge' });
    const free = position(store).fields;

    store.dispatch(placeHardwareFromEdge('snap'));
    const kept = position(store);
    expect(kept.action).toBe('Place freely');
    expect(kept.choices).toEqual({ edge: '0', 'edge-measured-from': 'middle' });
    // Up the right side is up: five under its middle.
    expect(kept.fields).toEqual({ ...free, 'From the edge': '12', 'From the middle': '−5' });
  });

  it('says what is along a top edge to the right, though the outline runs left there', () => {
    const store = flap();
    store.dispatch(addHardwareHole('flap', 'other', at(60, 55), 2, 'snap'));
    store.dispatch(placeHardwareFromEdge('other'));
    expect(position(store, 'other').choices).toEqual({ edge: '1', 'edge-measured-from': 'middle' });
    expect(position(store, 'other').fields).toMatchObject({
      'From the edge': '5',
      'From the middle': '10',
    });
  });

  it('says how far a hole beside a cut-out is from the window’s corner, and not a minus', () => {
    const store = flap();
    const window = rectShape(at(60, 15), 20, 20);
    store.dispatch(addCutOut('flap', 'window', { kind: 'shape', shape: window }));
    // 8 mm right of the window, 12 mm up from its bottom corner and 8 under its top one.
    store.dispatch(placeFeatures(['snap'], 'y', 25));
    store.dispatch(placeHardwareFromEdge('snap'));
    for (const [way, distance] of [
      ['before', '12'],
      ['after', '8'],
    ] as const) {
      const { project } = store.getState().document;
      const hole = findFeature(project, 'snap')!.feature as HoleFromEdge;
      expect(hole.source.sourceId).toBe('window');
      store.dispatch(
        setDerivation('snap', distancesFrom(project, hole, hole.source.op.edge, [way])!),
      );
      expect(position(store).fields).toMatchObject({
        'From the edge': '8',
        'From the side': distance,
      });
    }
  });

  it('says them in inches to a maker who works in them', () => {
    const store = flap();
    store.dispatch(placeHardwareFromEdge('snap'));
    expect(position(store, 'snap', { length: 'in', area: 'ft2' }).fields).toMatchObject({
      'From the edge': '0.472',
      'From the middle': '−0.197',
    });
  });

  it('says why a hole can be kept from none, rather than leaving the action out', () => {
    const store = flap();
    store.dispatch(setShape('outline', { type: 'circle', centre: at(80, 25), radius: 40 }));
    const { action, refused, html } = position(store);
    expect([action, refused]).toEqual(['Keep from an edge', true]);
    expect(html).toContain('No edge here is straight with a corner at its end');

    const pair = flap();
    const axis = { kind: 'line' as const, origin: at(50, 0), angleRad: Math.PI / 2 };
    pair.dispatch(mirrorFeatures(['snap'], ['pair'], axis));
    expect(position(pair, 'pair').refused).toBe(true);
    expect(position(pair, 'pair').html).toContain('so it goes where that does');
  });

  it('asks for another edge where a hole’s own is gone, and is still there to answer', () => {
    const store = flap();
    const window = rectShape(at(30, 20), 20, 10);
    store.dispatch(addCutOut('flap', 'window', { kind: 'shape', shape: window }));
    store.dispatch(placeHardwareFromEdge('snap'));
    // Rounded right down, its right side is an edge no longer.
    const shape = rectShape(at(0, 0), 100, 60);
    store.dispatch(
      setShape('outline', { ...shape, radii: { ...shape.radii, bottomRight: 30, topRight: 30 } }),
    );
    const { choices, fields, action, refused } = position(store);
    expect(choices).toEqual({ edge: 'none' });
    expect(fields).toEqual({});
    expect([action, refused]).toEqual(['Place freely', true]);
  });

  it('asks nothing of a locked hole, and still shows where it is', () => {
    const store = flap();
    store.dispatch(placeHardwareFromEdge('snap'));
    store.dispatch(setFeatureLocked(['snap'], true));
    const { fields, html } = position(store);
    expect(fields).toMatchObject({ 'From the edge': '12' });
    expect(html).toMatch(/<fieldset class="cells" disabled=""/);
  });
});
