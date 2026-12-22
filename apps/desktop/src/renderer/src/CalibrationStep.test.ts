import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { CalibrationStep } from './CalibrationStep.js';
import { I18nProvider } from './i18n.js';

describe('measuring the calibration page with inches chosen (9.32)', () => {
  it('asks for both lines in the millimetres the page prints beside them', () => {
    const html = renderToStaticMarkup(
      createElement(
        I18nProvider,
        { value: createI18n('en', undefined, { length: 'in', area: 'ft2' }) },
        createElement(CalibrationStep, {
          printer: 'Test',
          paper: 'Letter',
          canPrint: true,
          page: null,
          onSaved() {},
          onCancel() {},
        }),
      ),
    );
    const units = [...html.matchAll(/field-suffix">([^<]*)</g)].map((match) => match[1]);
    expect(units).toEqual(['mm', 'mm']);
  });
});
