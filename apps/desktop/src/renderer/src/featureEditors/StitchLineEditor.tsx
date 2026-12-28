import { useState, type ReactNode } from 'react';
import type { Derivation, Problem } from '@leathercad/domain';

import { useCornerFocus } from '../cornerFocus.js';
import type { OpenSide } from '../offsetRun.js';
import { describeProblem } from '../problemText.js';
import { NumberField } from '../NumberField.js';
import { useI18n } from '../i18n.js';
import { Select } from '../Select.js';

type Offset = Extract<Derivation, { type: 'offset' }>;
type Between = Extract<Offset['run'], { kind: 'between' }>;

/**
 * How far from the edge the thread runs.
 *
 * The edge margin sets the inset; the run chooses the contour corners it
 * follows. Neither copies the edge: changing the outline moves the stitching
 * with it.
 *
 * **Edge margin**, not "inset", because the same number has to read correctly
 * round a cut-out: there the line runs *away* from the hole and into the
 * leather (D6), so it grows rather than shrinks. What the maker measures is
 * the margin of leather between the stitching and the edge, and that is the
 * same quantity either way round.
 *
 * On a rectangle square to the board the runs that leave one side open are
 * named for it — *Open at the top* — which is the choice a screen reader is
 * given too (Q48). The corners are numbered on the board while a corner field
 * has focus, so a run between any two of them is chosen by sight, not guessed.
 */
export function StitchLineEditor({
  op,
  length,
  onChange,
  anchors,
  sides,
  cornersOf,
  canChooseRun,
  refusal,
}: {
  op: Offset;
  /** The length it came out as, which the margin decides. */
  length: ReactNode;
  onChange: (op: Offset) => void;
  anchors: readonly number[];
  /** The runs named by the side they leave open, or null when the outline has no sides to name. */
  sides: readonly (readonly [OpenSide, Between])[] | null;
  /** The outline whose corners the corner fields name. */
  cornersOf: string;
  canChooseRun: boolean;
  refusal: (op: Offset) => Problem | null;
}) {
  const { t } = useI18n();
  const focus = useCornerFocus(cornersOf);
  const [problem, setProblem] = useState<Problem | null>(null);
  const change = (next: Offset) => {
    const reason = refusal(next);
    setProblem(reason);
    if (reason === null) onChange(next);
  };
  const run = op.run;
  // Chosen by corners, it reads *Between corners* while the maker edits them,
  // even through a pair that is a named side: the select never jumps under
  // them. A run opened, or chosen by name, reads as its side.
  const [byCorners, setByCorners] = useState(false);
  const named = sides?.find(
    ([, side]) =>
      !byCorners &&
      run.kind === 'between' &&
      side.fromAnchor === run.fromAnchor &&
      side.toAnchor === run.toAnchor,
  );
  const cornerField = (value: number, label: string, update: (anchor: number) => void) => (
    <div className="field">
      <span className="field-label">{label}</span>
      <Select
        label={label}
        value={String(value)}
        {...focus}
        options={(anchors.includes(value) ? anchors : [value, ...anchors]).map((index) => ({
          value: String(index),
          label: t('editor.run.corner', { number: index + 1 }),
        }))}
        onChange={(picked) => {
          const anchor = anchors.find((index) => String(index) === picked);
          if (anchor !== undefined) update(anchor);
        }}
      />
    </div>
  );
  return (
    <>
      <NumberField
        label={t('editor.edgeMargin')}
        value={op.distanceMm}
        min={0.1}
        step={0.5}
        onCommit={(distanceMm) => change({ ...op, distanceMm })}
      />
      {length}
      {canChooseRun && (
        <>
          <div className="field">
            <span className="field-label">{t('editor.run.label')}</span>
            <Select
              testId="stitch-run"
              label={t('editor.run.label')}
              value={named === undefined ? run.kind : `open-${named[0]}`}
              options={[
                { value: 'whole', label: t('editor.run.whole') },
                ...(sides ?? []).map(([name]) => ({
                  value: `open-${name}`,
                  label: t(`editor.run.open.${name}`),
                })),
                ...(anchors.length > 1 || run.kind === 'between'
                  ? [{ value: 'between', label: t('editor.run.between') }]
                  : []),
              ]}
              onChange={(picked) => {
                setByCorners(picked === 'between');
                const first = anchors[0];
                const second = anchors.at(-1);
                const side = sides?.find(([name]) => `open-${name}` === picked);
                if (side !== undefined) change({ ...op, run: side[1] });
                else if (picked === 'whole') change({ ...op, run: { ...run, kind: 'whole' } });
                else if (first !== undefined && second !== undefined)
                  change({
                    ...op,
                    run: { ...run, kind: 'between', fromAnchor: first, toAnchor: second },
                  });
              }}
            />
          </div>
          {run.kind === 'between' && (
            <>
              {cornerField(run.fromAnchor, t('editor.run.from'), (anchor) =>
                change({ ...op, run: { ...run, fromAnchor: anchor } }),
              )}
              {cornerField(run.toAnchor, t('editor.run.to'), (anchor) =>
                change({ ...op, run: { ...run, toAnchor: anchor } }),
              )}
            </>
          )}
        </>
      )}
      {problem !== null && (
        <p className="reason" role="status" data-testid="stitch-run-refusal">
          {describeProblem(problem, t)}
        </p>
      )}
    </>
  );
}
