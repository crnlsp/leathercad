import type { DrawMode, EditPointsOptions, HardwareOptions } from '@leathercad/editor';
import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { toolSize, typed } from '../../shared/lengths.js';
import { DRAW_GROUPS } from './drawModes.js';
import { useI18n } from './i18n.js';
import { useKeyLabel } from './keyCaps.js';
import { NumberField } from './NumberField.js';

import { HARDWARE_TYPES, PUNCH_SIZES_MM } from './punches.js';
import { FeatureMark } from './icons/marks.js';
import type { Mark } from './icons/markFor.js';
import { DRAWING_TOOL_IDS } from './tools.js';
import { Tooltip } from './Tooltip.js';
import { fitWorkRow, type WorkRowFit } from './workRow.js';
import { Select } from './Select.js';

/** The line each choice makes, as the board draws it (decisions §4.1). */
const MARK_OF: Readonly<Record<DrawMode, Mark>> = {
  outline: 'cut-edge',
  'cut-out': 'cut-out',
  stitch: 'stitch-line',
  'stitch-allowance': 'seam-allowance',
  fold: 'fold-valley',
  marking: 'marking',
};

const DRAW_MODES: readonly DrawMode[] = DRAW_GROUPS.flatMap((entry) => entry.modes);

/**
 * The active tool's options, in the work bar (F.8) — **always present**, so
 * the bar keeps its height and the board never jumps when the tool changes
 * (UI Foundations §7.1).
 *
 * *Draw as* is offered only while a drawing tool is active: it does not change
 * what a click *does*, it changes what the drawn line is *called*, and for
 * Select, Rotate or Scale that is a setting with no effect. A fold line can be
 * drawn with any of the five drawing tools, so a tool per combination would be
 * fifteen buttons for three ideas. Its choices stand in one well, as one
 * control, in the workshop's groups — cut, stitch, mark (MS.5) — with a line
 * between groups and each group named for a screen reader; *Draw as* stays
 * outside the well, so it is never taken for a choice. They become a select
 * where `fit` has no room for them (MS.7).
 * Hardware asks its own question here.
 */
export function ToolOptions({
  toolId,
  drawAs,
  onDrawAs,
  hardware,
  onHardware,
  points,
  onPoints,
  fit,
}: {
  toolId: string;
  drawAs: DrawMode;
  onDrawAs: (next: DrawMode) => void;
  hardware: HardwareOptions;
  onHardware: (next: HardwareOptions) => void;
  points: EditPointsOptions;
  onPoints: (next: EditPointsOptions) => void;
  /** What row 3 has room for (`useWorkRowFit`). */
  fit: WorkRowFit;
}) {
  const { t, length } = useI18n();
  // The radius R rounds a picked corner to (3.9d). Asked here rather than
  // after the key, so rounding stays one keystroke, like the punch size.
  if (toolId === 'points') {
    return (
      <div className="tool-options" data-testid="tool-options">
        <NumberField
          label={t('toolOptions.cornerRadius')}
          value={points.cornerRadiusMm}
          min={0.1}
          step={0.5}
          onCommit={(cornerRadiusMm) => onPoints({ ...points, cornerRadiusMm })}
        />
      </div>
    );
  }

  if (toolId !== 'hardware') {
    if (!DRAWING_TOOL_IDS.has(toolId)) {
      return <div className="tool-options" data-testid="tool-options" />;
    }
    /**
     * A choice's face: the line it makes and its word. Its mark is drawn in the
     * text's colour, as the rail's icons are; only the chosen one takes the
     * colour its line has on the board, so the row has one coloured thing in it.
     */
    const face = (mode: DrawMode, chosen: boolean) => (
      <>
        <FeatureMark mark={MARK_OF[mode]} tone={chosen ? 'role' : 'current'} />
        {t(`drawMode.${mode}`)}
      </>
    );
    return (
      <>
        <div className="tool-options drawing-options" data-testid="tool-options">
          <span className="draw-as-label">{t('toolOptions.drawAs')}</span>
          {fit.choices === 'select' ? (
            <Select
              testId="draw-as-select"
              label={t('toolOptions.drawAs')}
              value={drawAs}
              options={DRAW_MODES.map((mode) => ({ value: mode, label: t(`drawMode.${mode}`) }))}
              onChange={onDrawAs}
            />
          ) : (
            <div className="draw-as-choices">
              {DRAW_GROUPS.map(({ group, modes }) => (
                <div
                  key={group}
                  className="draw-group"
                  role="group"
                  aria-label={t(`drawGroup.${group}`)}
                >
                  {modes.map((mode) => (
                    <Tooltip key={mode} text={t(`drawModeTip.${mode}`)}>
                      <button
                        type="button"
                        className={mode === drawAs ? 'chip active' : 'chip'}
                        data-testid={`draw-as-${mode}`}
                        aria-pressed={mode === drawAs}
                        onClick={() => onDrawAs(mode)}
                      >
                        {face(mode, mode === drawAs)}
                      </button>
                    </Tooltip>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        {/* The same choices with nothing given way, laid out and never seen nor
            reached, so each part's width is known before it is shown (MS.7). */}
        <div className="draw-as-measure" aria-hidden="true" inert>
          <div className="tool-options drawing-options draw-as-copy">
            <span className="draw-as-label">{t('toolOptions.drawAs')}</span>
            <div className="draw-as-choices">
              {DRAW_GROUPS.map(({ group, modes }) => (
                <div key={group} className="draw-group">
                  {modes.map((mode) => (
                    <button key={mode} type="button" className="chip" tabIndex={-1}>
                      {face(mode, false)}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="tool-options" data-testid="tool-options">
      <div className="field">
        <span className="field-label">{t('toolOptions.punch')}</span>
        <Select
          testId="hardware-diameter"
          label={t('toolOptions.punch')}
          value={String(hardware.diameterMm)}
          options={PUNCH_SIZES_MM.map((mm) => ({
            value: String(mm),
            label: length(toolSize(typed(mm))),
          }))}
          onChange={(mm) => onHardware({ ...hardware, diameterMm: Number(mm) })}
        />
      </div>
      <div className="field">
        <span className="field-label">{t('toolOptions.for')}</span>
        <Select
          testId="hardware-type"
          label={t('toolOptions.for')}
          value={hardware.hardwareType}
          options={HARDWARE_TYPES.map((type) => ({ value: type, label: t(`hardware.${type}`) }))}
          onChange={(hardwareType) => onHardware({ ...hardware, hardwareType })}
        />
      </div>
    </div>
  );
}

/** Everything shown: before the first measure, and while the row has room. */
const WHOLE_ROW: WorkRowFit = { allKeys: true, choices: 'chips' };

/**
 * What row 3 keeps on a narrow window (MS.7): `fitWorkRow` over the widths of
 * the row's parts as drawn, and the room the row has.
 *
 * The parts are read where they are always laid out whole, whatever is shown:
 * Draw as's copy (`.draw-as-copy`), from the edges of its parts,
 * so its margins and gaps are counted as drawn; and "? all keys"'s copy
 * (`.work-hints-copy`, `OptionHints`'). Measured before the first paint, and
 * again when the window, a copy, the words or the keys change.
 * Widths are rounded out and the room down, so what is kept always fits.
 *
 * The row is given as a ref to set on it, not one to read: it is there only
 * while a project is open, so the measuring starts when it appears.
 *
 * @param drawing whether the row holds Draw as: a drawing tool, on Design
 * @returns what the row keeps, and the ref for the row
 */
export function useWorkRowFit(
  drawing: boolean,
): readonly [WorkRowFit, (row: HTMLElement | null) => void] {
  const { t } = useI18n();
  const label = useKeyLabel();
  const [fit, setFit] = useState<WorkRowFit>(WHOLE_ROW);
  const [row, setRow] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (row === null) return;
    const copy = row.querySelector('.draw-as-copy');
    const keys = row.querySelector('.work-hints-copy');
    const measure = (): void => {
      const style = getComputedStyle(row);
      const gap = Number.parseFloat(style.columnGap) || 0;
      const padding =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const width = (element: Element | null): number =>
        element === null ? 0 : element.getBoundingClientRect().width;
      // The label and the gap after it: up to the well the choices stand in.
      const choicesOf = copy?.querySelector('.draw-as-choices') ?? null;
      const drawAs =
        copy === null || choicesOf === null
          ? 0
          : choicesOf.getBoundingClientRect().left - copy.getBoundingClientRect().left;
      const next = fitWorkRow(
        {
          // The gap after the options, and the row's padding.
          frame: Math.ceil(gap + padding),
          drawAs: Math.ceil(drawAs),
          choices: Math.ceil(width(choicesOf)),
          allKeys: Math.ceil(width(keys)),
        },
        Math.floor(row.clientWidth),
      );
      setFit((previous) =>
        previous.allKeys === next.allKeys && previous.choices === next.choices ? previous : next,
      );
    };
    measure();
    // Applied in the frame the size changed in, before it is painted: the row
    // is never seen running past the window, and a test that waits a frame
    // after a resize reads the row fitted to it.
    const observer = new ResizeObserver(() => flushSync(measure));
    for (const element of [row, copy, keys]) if (element !== null) observer.observe(element);
    return () => observer.disconnect();
    // The copy is there only while Draw as is; the words and the keys' labels
    // are what the widths are made of.
  }, [row, drawing, t, label]);

  return [fit, setRow];
}
