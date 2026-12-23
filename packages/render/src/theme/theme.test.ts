import { LAYER_ROLES } from '@leathercad/domain';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  ACCENT,
  CANVAS,
  CONFIRM,
  DASH_LEGIBLE_PX,
  ACTION,
  GROUND,
  PAPER_FURNITURE,
  ROLE_STYLES,
  SHEET,
  SHELL,
  STATE,
  cssVariables,
  screenDash,
} from './index.js';

describe('the role table', () => {
  it('styles every role once, for screen and paper both', () => {
    for (const role of LAYER_ROLES) {
      const style = ROLE_STYLES[role];
      expect(style.colour).toMatch(/^#[0-9a-f]{6}$/);
      expect(style.widthPx).toBeGreaterThan(0);
      expect(style.widthMm).toBeGreaterThan(0);
      // An odd-length dash array repeats itself swapped, which is a different
      // rhythm on the second pass. Every rhythm is dash, gap pairs.
      expect(style.dashMm.length % 2).toBe(0);
      for (const length of style.dashMm) expect(length).toBeGreaterThan(0);
    }
  });
});

describe('screenDash — true, or none', () => {
  // UI Foundations §2: a dash rhythm is a code. Drawn at its real size or not
  // at all — never stretched to stay visible, which would make a line claim a
  // spacing it does not have.
  const dash = fc.array(fc.double({ min: 0.1, max: 20, noNaN: true }), {
    minLength: 1,
    maxLength: 4,
  });
  const pxPerMm = fc.double({ min: 0.05, max: 400, noNaN: true });

  it('is the true pattern or solid, and never anything in between', () => {
    fc.assert(
      fc.property(dash, pxPerMm, (pattern, scale) => {
        const drawn = screenDash(pattern, scale);
        return drawn.length === 0 || drawn === pattern;
      }),
    );
  });

  it('draws the rhythm exactly when its smallest segment is legible', () => {
    fc.assert(
      fc.property(dash, pxPerMm, (pattern, scale) => {
        const legible =
          scale >= CANVAS.bands.solidDashBelowPxPerMm &&
          Math.min(...pattern) * scale >= DASH_LEGIBLE_PX;
        return screenDash(pattern, scale).length > 0 === legible;
      }),
    );
  });

  it('leaves a solid line solid', () => {
    expect(screenDash([], 4)).toEqual([]);
  });

  it('breaks even a 4 mm line, on paper and on the board, so a short fold is never a cut', () => {
    // A strap's fold beside its buckle's slot is 6.5 mm long. With the long
    // dash first it was all dash: solid, as only a cut may be.
    const lineMm = 4;
    for (const [role, { dashMm }] of Object.entries(ROLE_STYLES)) {
      if (dashMm.length === 0) continue;
      const legibleAt = DASH_LEGIBLE_PX / Math.min(...dashMm);
      const onBoard = screenDash(dashMm, Math.max(legibleAt, CANVAS.bands.solidDashBelowPxPerMm));
      for (const rhythm of [dashMm, onBoard]) {
        expect(rhythm[0], `${role} is drawn dashed`).toBeGreaterThan(0);
        // Every backend starts a line at the start of its rhythm.
        expect(
          rhythm[0]! + rhythm[1]!,
          `${role}: its first gap ends inside the line`,
        ).toBeLessThanOrEqual(lineMm);
      }
    }
  });
});

describe('cssVariables', () => {
  it('names every token as a custom property, with a value', () => {
    const variables = cssVariables('comfortable');
    for (const [name, value] of Object.entries(variables)) {
      expect(name).toMatch(/^--[a-z0-9-]+$/);
      expect(value.trim()).not.toBe('');
    }
  });

  it('changes row heights for compact density and nothing about the type', () => {
    const comfortable = cssVariables('comfortable');
    const compact = cssVariables('compact');
    expect(Object.keys(compact).sort()).toEqual(Object.keys(comfortable).sort());
    expect(compact['--h-control']).not.toBe(comfortable['--h-control']);
    for (const name of Object.keys(comfortable).filter((key) => key.startsWith('--t-'))) {
      expect(compact[name]).toBe(comfortable[name]);
    }
  });

  it('carries the frame’s columns, as the requirements’ §5 sizes them (U.5)', () => {
    expect(cssVariables('comfortable')).toMatchObject({
      '--rail-w-expanded': '152px',
      '--rail-w-collapsed': '56px',
      '--parts-width': '224px',
      '--parts-width-narrow': '208px',
      '--properties-width': '264px',
      '--panel-strip': '40px',
    });
  });

  it('gives the stylesheet the rulers’ widths, so what floats on the board keeps off them (U.19)', () => {
    expect(cssVariables('comfortable')).toMatchObject({
      '--ruler-top': `${String(CANVAS.ruler.thicknessPx)}px`,
      '--ruler-left': `${String(CANVAS.ruler.leftThicknessPx)}px`,
    });
  });

  it('holds the work bar and the status bar to fixed heights, whatever is in them (U.5)', () => {
    // Set by their content, the status bar grew 1 px with the panels' chips
    // and moved the board, its fit and every pixel reference.
    expect(cssVariables('comfortable')).toMatchObject({
      '--work-bar-h': '36px',
      '--status-bar-h': '28px',
    });
  });
});

/** WCAG relative luminance and contrast — how the spec states its colour claims. */
function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('the four planes (F.5)', () => {
  it('sets ink on the ground at the contrast the spec claims', () => {
    // UI Foundations §5.2: ink about 14 : 1 (13.97 measured — the spec said
    // "above 14", corrected when built), well past AAA's 7; ink-dim 4.6 : 1.
    expect(contrast(GROUND.ink, GROUND.ground)).toBeGreaterThan(7);
    expect(contrast(GROUND.inkDim, GROUND.ground)).toBeGreaterThan(4.5);
  });

  it('draws every role legibly on the ground — except construction, faint on purpose', () => {
    for (const role of LAYER_ROLES) {
      if (role === 'construction') continue;
      expect(contrast(ROLE_STYLES[role].colour, GROUND.ground), role).toBeGreaterThan(3);
    }
  });

  it('keeps severity readable on the plane it is drawn on', () => {
    for (const severity of ['error', 'warning', 'info'] as const) {
      expect(contrast(STATE.ground[severity], GROUND.ground), severity).toBeGreaterThan(3);
      expect(contrast(STATE.shell[severity], SHELL[800]), severity).toBeGreaterThan(3);
    }
  });

  it('draws the it-worked tick — the latest version, a file written — readably on the shell (8.9, U.25)', () => {
    // The status bar, Settings, and a chip tinted from either.
    for (const surface of [SHELL[700], SHELL[800], SHELL[900]]) {
      expect(contrast(CONFIRM.ok, surface), surface).toBeGreaterThanOrEqual(3);
    }
    expect(cssVariables('comfortable')['--ok']).toBe(CONFIRM.ok);
  });

  it('shows a scrollbar on every shell surface that scrolls, and the focus ring too (U.20)', () => {
    // The rail and the panels, the dialogs, and the menus.
    for (const surface of [SHELL[700], SHELL[800], SHELL[900]]) {
      expect(contrast(SHELL.scrollbar, surface), surface).toBeGreaterThanOrEqual(3);
      expect(contrast(ACCENT.tan, surface), surface).toBeGreaterThanOrEqual(3);
    }
    expect(cssVariables('comfortable')['--scrollbar']).toBe(SHELL.scrollbar);
  });

  it('sets the shell’s words at AA on every surface they sit on (U.19)', () => {
    // Text reads on all four. text-dim — the selection bar, a key's cap, a
    // count in Parts — on shell-0 to shell-2 only: on shell-3 it is 4.3 : 1,
    // so nothing dim is set on a lit row or on Export PDF's main half.
    for (const surface of [SHELL[900], SHELL[800], SHELL[700], SHELL[600]]) {
      expect(contrast(SHELL.text, surface), surface).toBeGreaterThanOrEqual(4.5);
    }
    for (const surface of [SHELL[900], SHELL[800], SHELL[700]]) {
      expect(contrast(SHELL.textDim, surface), surface).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(ACCENT.onTan, ACCENT.tan)).toBeGreaterThanOrEqual(4.5);
  });

  it('reads a severity’s words, Delete’s among them, wherever they are set (U.19)', () => {
    // Panels, dialogs and menus, and a menu's lit row: a destructive item is
    // lit with shell-2, since the error red on shell-3 is 4.2 : 1.
    for (const severity of ['error', 'warning', 'info'] as const) {
      for (const surface of [SHELL[900], SHELL[800], SHELL[700]]) {
        expect(
          contrast(STATE.shell[severity], surface),
          `${severity} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('gives the accent an on-dark and an on-light value', () => {
    expect(contrast(ACCENT.tan, SHELL[800])).toBeGreaterThan(3);
    expect(contrast(ACCENT.tanInk, GROUND.ground)).toBeGreaterThan(3);
  });

  it('keeps every mark legible on a piece, either fill (R-02)', () => {
    // Inside a piece every line, problem marker and selection halo now sits
    // on the piece fill rather than the ground: 3 : 1 for marks still holds,
    // and ink stays a body text's 4.5 : 1 and more.
    for (const piece of [GROUND.pieceFill, GROUND.pieceFillSelected]) {
      for (const role of LAYER_ROLES) {
        if (role === 'construction') continue;
        expect(contrast(ROLE_STYLES[role].colour, piece), `${role} on ${piece}`).toBeGreaterThan(3);
      }
      for (const severity of ['error', 'warning', 'info'] as const) {
        expect(contrast(STATE.ground[severity], piece), severity).toBeGreaterThan(3);
      }
      expect(contrast(ACCENT.tanInk, piece)).toBeGreaterThan(3);
      expect(contrast(GROUND.ink, piece)).toBeGreaterThan(4.5);
    }
  });

  it('sets the board’s words at the contrast R-01 promises, on the halo they sit on', () => {
    // Every caption and dimension value draws on a halo of the ground, so the
    // ground is what each is read against, over a piece or a line alike.
    expect(CANVAS.text.halo).toBe(GROUND.ground);
    expect(contrast(GROUND.label, GROUND.ground)).toBeGreaterThanOrEqual(6);
    expect(contrast(ROLE_STYLES.annotation.colour, GROUND.ground)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(GROUND.ink, GROUND.ground)).toBeGreaterThanOrEqual(4.5);
  });

  it('sets the Sheets view’s words at AA on what they sit on (U.9, R-08)', () => {
    // A sheet's number and the names under it sit on the sheets' ground.
    expect(contrast(GROUND.label, SHEET.ground)).toBeGreaterThanOrEqual(4.5);
  });

  it('gives Print fills its words read on, standing out on the shell (U.7)', () => {
    // R-06's on-primary: AA on Print's main half, hovered or not, and on the indicator's warning and error.
    for (const fill of [ACTION.primary, ACTION.primaryHover]) {
      expect(contrast(ACTION.onPrimary, fill)).toBeGreaterThanOrEqual(4.5);
    }
    for (const severity of ['warning', 'error'] as const) {
      expect(contrast(ACTION.onPrimary, STATE.shell[severity]), severity).toBeGreaterThanOrEqual(
        4.5,
      );
    }
    for (const shell of [SHELL[900], SHELL[800], SHELL[700]]) {
      expect(contrast(ACTION.primary, shell)).toBeGreaterThan(3);
    }
  });

  it('ready keeps its words readable (MS.1)', () => {
    expect(contrast(ACTION.onPrimary, ACTION.ready)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ACTION.onPrimary, ACTION.readySide)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(SHELL.text, SHELL[600])).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps Export PDF’s words readable on both of its halves (U.7)', () => {
    for (const fill of [SHELL[600], ACTION.secondarySide]) {
      expect(contrast(SHELL.text, fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('text on the board (R-01)', () => {
  it('sets a caption’s name, its detail and a dimension’s value at 12/16, at three weights', () => {
    expect(CANVAS.text.name).toEqual({ weight: 600, sizePx: 12, lineHeightPx: 16 });
    expect(CANVAS.text.meta).toEqual({ weight: 400, sizePx: 12, lineHeightPx: 16 });
    expect(CANVAS.text.value).toEqual({ weight: 500, sizePx: 12, lineHeightPx: 16 });
  });

  it('never sets anything on the board below 12 px', () => {
    expect(CANVAS.text.minPx).toBe(12);
    for (const voice of [CANVAS.text.name, CANVAS.text.meta, CANVAS.text.value]) {
      expect(voice.sizePx).toBeGreaterThanOrEqual(CANVAS.text.minPx);
    }
    // The tape join's words on the design board too.
    expect(SHEET.joinLabelPx).toBeGreaterThanOrEqual(CANVAS.text.minPx);
  });

  it('haloes each in 4 px of the ground', () => {
    expect(CANVAS.text.haloPx).toBe(4);
  });
});

describe('the grid tiers (F.5, R-02)', () => {
  it('drops each tier out where it would become texture', () => {
    // R-02, in CSS pixels per millimetre: 1 mm from 6 (160 %), 10 mm from 1.5
    // (40 %), 100 mm always. UI Foundations §9.1 had 4 and 0.6, in device
    // pixels, so a 2× display drew them from half the zoom.
    expect(CANVAS.grid.map((tier) => [tier.stepMm, tier.minPxPerMm])).toEqual([
      [1, 6],
      [10, 1.5],
      [100, 0],
    ]);
  });

  it('draws every dash solid below 0.6 px/mm, however long its segments', () => {
    expect(screenDash([7, 2, 1.5, 2], 0.59)).toEqual([]);
    expect(screenDash([40, 40], 0.5)).toEqual([]);
  });
});

describe('role colours on the shell (F.6)', () => {
  // A mark in the tree or the rail sits on the dark shell, where the canvas's
  // ink is invisible. Decisions §3: hue identity is the invariant, not the
  // exact value — so each role has a shell value of the same hue.
  const hue = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r!, g!, b!);
    const min = Math.min(r!, g!, b!);
    if (max === min) return 0;
    const d = max - min;
    const h = max === r ? ((g! - b!) / d) % 6 : max === g ? (b! - r!) / d + 2 : (r! - g!) / d + 4;
    return (h * 60 + 360) % 360;
  };

  it('keeps each role in its own hue', () => {
    for (const role of LAYER_ROLES) {
      const { colour, shell } = ROLE_STYLES[role];
      const apart = Math.abs(hue(colour) - hue(shell));
      expect(Math.min(apart, 360 - apart), role).toBeLessThan(6);
    }
  });

  it('reads on every shell surface a mark sits on', () => {
    for (const role of LAYER_ROLES) {
      for (const surface of [SHELL[700], SHELL[800]]) {
        expect(contrast(ROLE_STYLES[role].shell, surface), role).toBeGreaterThan(3);
      }
    }
  });
});

describe('ink and not-ink (7.4b, 7.4c)', () => {
  const rgb = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const distance = (a: string, b: string): number => {
    const [x, y] = [rgb(a), rgb(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  };

  it('draws screen-only furniture in a colour no print grey can be', () => {
    // Everything on paper is black or grey, so a coloured line on the Sheets
    // view is, by construction, something that will not print.
    const [r, g, b] = rgb(SHEET.furniture);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(80);
  });

  it('keeps it apart from every role, and from error, warning and the accent', () => {
    for (const role of LAYER_ROLES) {
      expect(distance(SHEET.furniture, ROLE_STYLES[role].colour), role).toBeGreaterThan(90);
    }
    for (const other of [
      STATE.ground.error,
      STATE.ground.warning,
      STATE.ground.info,
      ACCENT.tanInk,
    ]) {
      expect(distance(SHEET.furniture, other), other).toBeGreaterThan(90);
    }
  });

  it('reads on the paper and on both grounds it is drawn on', () => {
    for (const ground of [SHEET.paper, SHEET.ground, GROUND.ground]) {
      expect(contrast(SHEET.furniture, ground), ground).toBeGreaterThan(3);
    }
  });

  it('makes the paper the lightest thing on the Sheets view', () => {
    expect(contrast(SHEET.paper, SHEET.ground)).toBeGreaterThan(1.3);
    expect(contrast(SHEET.paperEdge, SHEET.paper)).toBeGreaterThan(2);
  });

  it('prints a join in a rhythm no pattern role uses', () => {
    for (const role of LAYER_ROLES) {
      expect(ROLE_STYLES[role].dashMm, role).not.toEqual(PAPER_FURNITURE.join.dashMm);
    }
  });
});
