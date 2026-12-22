import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { I18nProvider } from './i18n.js';
import { NumberField } from './NumberField.js';

/** A field of `value`, as a maker who reads `unit` sees it: its text, and what stands beside it. */
function seen(unit: 'mm' | 'in', props: Partial<Parameters<typeof NumberField>[0]> = {}) {
  const i18n = createI18n('en', undefined, { length: unit, area: 'dm2' });
  const field = createElement(NumberField, { label: 'X', value: 95.25, onCommit() {}, ...props });
  const html = renderToStaticMarkup(createElement(I18nProvider, { value: i18n }, field));
  return [/ value="([^"]*)"/, /field-suffix">([^<]*)</].map((part) => part.exec(html)?.[1]);
}

/**
 * A bare number is read in the unit the field names (9.32), so a field of
 * lengths that named none, or another, would cut wrong leather.
 */
describe('a field names the unit it reads', () => {
  it('shows a length in the maker’s unit, and says which', () => {
    expect(seen('mm')).toEqual(['95.25', 'mm']);
    expect(seen('in')).toEqual(['3.75', 'in']);
  });

  it('keeps a pitch, and a measured page, in millimetres beside inches', () => {
    expect(seen('in', { suffix: 'mm', value: 3.85 })).toEqual(['3.85', 'mm']);
  });

  it('leaves an angle and a count as they are', () => {
    expect(seen('in', { suffix: '°', value: 45 })).toEqual(['45', '°']);
    expect(seen('in', { suffix: '', value: 2 })).toEqual(['2', undefined]);
  });
});
