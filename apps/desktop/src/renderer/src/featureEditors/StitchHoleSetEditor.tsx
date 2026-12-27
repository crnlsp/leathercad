import { formatEditable } from '@leathercad/core';
import {
  MIN_HOLES_IN_A_SET,
  MIN_PITCH_MM,
  toothOfStyle,
  type Derivation,
  type Severity,
  type StitchHoles,
  type Tooth,
} from '@leathercad/domain';
import type { Iron } from '@leathercad/platform';
import { useId, useState } from 'react';

import { TOOL_UNIT, toolSize, typed } from '../../../shared/lengths.js';
import { Disclosure } from '../Disclosure.js';
import { NumberField } from '../NumberField.js';
import { ironOf, shownTooth, slitRefusal, withIron, withTypedTooth } from '../irons.js';
import { useKeysInSentences } from '../keyCaps.js';
import { useI18n } from '../i18n.js';
import { Icon } from '../icons/Icon.js';
import { HelpTip } from '../Tooltip.js';
import { SeverityGlyph } from '../SeverityGlyph.js';
import {
  SPACING_DECIMALS,
  describeSpacing,
  formatRuns,
  formatSpacing,
  spacingAgainstPitch,
  spacingGlyph,
} from '../spacing.js';
import { Select } from '../Select.js';

type HolesOp = Extract<Derivation, { type: 'stitch-holes' }>;

// Not iron ids: those are the maker's, and never empty or this.
const CUSTOM = '';
const THEIRS = '\u0000theirs';

/**
 * The iron, the policy, and what they actually produced.
 *
 * The readouts are the point of the panel as much as the inputs are. "How many
 * holes did that give me, and did the spacing come out near my iron" is a
 * question asked on every project, and answering it is the reason this is not
 * a vector editor.
 */
export function StitchHoleSetEditor({
  op,
  holes,
  reported,
  irons,
  open,
  onChange,
}: {
  op: HolesOp;
  /** Whether the line the holes follow has ends, which its offsets move the end holes in from (Q47). */
  open: boolean;
  /** The maker's irons, from Settings › My tools (U.13): what the Iron menu offers. */
  irons: readonly Iron[];
  holes: StitchHoles | undefined;
  /** Problems' severity for this set's spacing, if it reports one. */
  reported: Severity | undefined;
  onChange: (op: HolesOp) => void;
}) {
  const { t } = useI18n();
  const iron = ironOf(irons, op.pitchMm, op.ironLabel);
  // An iron the maker does not have — a file from another bench — keeps its
  // name here rather than reading as Custom: the set was made with it.
  const theirs = iron === undefined && op.ironLabel !== undefined ? op.ironLabel : undefined;

  return (
    <>
      <div className="field">
        <span className="field-label">{t('editor.iron')}</span>
        <span className="field-input">
          <Select
            testId="iron-preset"
            label={t('editor.iron')}
            value={iron?.id ?? (theirs === undefined ? CUSTOM : THEIRS)}
            options={[
              ...irons.map((each) => ({ value: each.id, label: each.name })),
              ...(theirs === undefined ? [] : [{ value: THEIRS, label: theirs }]),
              { value: CUSTOM, label: t('editor.custom') },
            ]}
            onChange={(picked) => {
              const chosen = irons.find((each) => each.id === picked);
              if (chosen === undefined) return;
              onChange(withIron(op, chosen));
            }}
          />
        </span>
      </div>

      <NumberField
        label={t('editor.pitch')}
        value={op.pitchMm}
        // The domain's floor, so the field and evaluation refuse the same
        // pitches (5.6).
        min={MIN_PITCH_MM}
        step={0.05}
        // The Spacing readout's precision, which "matches" is decided at.
        precision={SPACING_DECIMALS}
        suffix={TOOL_UNIT}
        // Typing a pitch by hand means it is no longer that iron's pitch, so
        // the label goes with it rather than lying about where the number came
        // from.
        onCommit={(pitchMm) => {
          const { ironLabel: _dropped, ...rest } = op;
          onChange({ ...rest, pitchMm });
        }}
      />

      <ToothFields op={op} onChange={onChange} />

      <div className="field">
        <span className="field-label">{t('editor.fit')}</span>
        <span className="field-input">
          <Select
            testId="hole-mode"
            label={t('editor.fit')}
            value={op.mode}
            options={(['fit-whole', 'exact-pitch'] as const).map((mode) => ({
              value: mode,
              label: t(`editor.holes.${mode}`),
            }))}
            onChange={(mode) => onChange({ ...op, mode })}
          />
        </span>
      </div>

      <div className="field">
        <span className="field-label">{t('editor.corners')}</span>
        <span className="field-input">
          <Select
            testId="corner-policy"
            label={t('editor.corners')}
            value={op.corners}
            options={(['hole-at-corner', 'continuous'] as const).map((corners) => ({
              value: corners,
              label: t(`editor.holes.${corners}`),
            }))}
            onChange={(corners) => onChange({ ...op, corners })}
          />
        </span>
      </div>

      {open && <EndOffsets op={op} onChange={onChange} />}

      {holes !== undefined && (
        <>
          {/* The two numbers this panel is for — what gets punched, and how
              far apart it came out — at the size a number is read at, then
              whether that is the iron's pitch (R-05). A third line, hole
              matching or thread length, has room below when it comes. */}
          <div className="readout">
            <span>{t('editor.holeCount')}</span>
            <b data-testid="hole-count">{holes.count}</b>
          </div>
          <div className="readout">
            <span>{t('editor.spacing')}</span>
            <b data-testid="achieved-spacing">
              {formatSpacing(holes.achievedPitchMm)}{' '}
              <span className="readout-unit">{TOOL_UNIT}</span>
            </b>
          </div>
          {holes.runs.length > 1 && (
            <div className="readout wide">
              <span>{t('editor.runs')}</span>
              <b data-testid="hole-runs">{formatRuns(holes.runs)}</b>
            </div>
          )}
          {/* Fewer than two holes have no spacing; Problems says so. */}
          {holes.count >= MIN_HOLES_IN_A_SET && (
            <SpacingLine
              spacingMm={holes.achievedPitchMm}
              pitchMm={op.pitchMm}
              reported={reported}
            />
          )}
        </>
      )}
    </>
  );
}

/**
 * How far the first and last holes sit in from the ends of an open line (Q47):
 * what clears a square-cornered pocket's end holes off its cut edge, where the
 * inset, which moves every hole, cannot. Nought is stored as no offset, so a
 * set never moved in keeps the file it had.
 */
function EndOffsets({ op, onChange }: { op: HolesOp; onChange: (op: HolesOp) => void }) {
  const { t } = useI18n();
  const set = (key: 'startOffsetMm' | 'endOffsetMm', value: number): void => {
    const { [key]: _dropped, ...rest } = op;
    onChange(value > 0 ? { ...rest, [key]: value } : rest);
  };
  return (
    <>
      <NumberField
        label={t('editor.startOffset')}
        value={op.startOffsetMm ?? 0}
        min={0}
        step={0.5}
        onCommit={(value) => set('startOffsetMm', value)}
      />
      <NumberField
        label={t('editor.endOffset')}
        value={op.endOffsetMm ?? 0}
        min={0}
        step={0.5}
        onCommit={(value) => set('endOffsetMm', value)}
      />
    </>
  );
}

/**
 * The *Hole shape* row (9.26): the shape each tooth cuts — a slit's length, blade,
 * angle and lean, or a round prong's diameter — said for every set, and typed
 * as a pitch is: a typed tooth is no longer the iron's. The iron answers it, so
 * its five fields wait behind the row until they are asked for. A set whose iron was
 * not said shows the French slit the board draws for it, and keeps no tooth
 * until one is typed (D26).
 */
function ToothFields({ op, onChange }: { op: HolesOp; onChange: (op: HolesOp) => void }) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const words = { t, enter: keys['enter'] ?? '' };
  const tooth = shownTooth(op);
  const type = (next: Tooth): void => onChange(withTypedTooth(op, next));
  const leanId = useId();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Disclosure
        testId="tooth-toggle"
        label={t('editor.tooth.shape')}
        says={
          tooth.kind === 'round'
            ? t('editor.tooth.saysRound', { diameter: toolSize(typed(tooth.diameterMm)) })
            : t('editor.tooth.saysSlit', { angle: formatEditable(Math.abs(tooth.slantDeg), 1) })
        }
        open={open}
        onOpen={setOpen}
      />
      {open && (
        <div className="nested-fields" role="group" aria-label={t('editor.tooth.shape')}>
          <div className="field">
            <span className="field-label">{t('editor.tooth.holes')}</span>
            <span className="field-input">
              <Select
                testId="tooth-shape"
                label={t('editor.tooth.holes')}
                value={tooth.kind}
                options={(['slit', 'round'] as const).map((kind) => ({
                  value: kind,
                  label: t(`editor.tooth.${kind}`),
                }))}
                onChange={(kind) =>
                  type(toothOfStyle(kind === 'round' ? 'round' : 'french', op.pitchMm))
                }
              />
            </span>
          </div>
          {tooth.kind === 'round' ? (
            <NumberField
              label={t('editor.diameter')}
              value={tooth.diameterMm}
              min={0.05}
              suffix={TOOL_UNIT}
              step={0.1}
              onCommit={(diameterMm) => type({ ...tooth, diameterMm })}
            />
          ) : (
            <>
              <NumberField
                label={t('editor.tooth.length')}
                value={tooth.lengthMm}
                min={0.05}
                suffix={TOOL_UNIT}
                step={0.05}
                refuse={(lengthMm) => slitRefusal(lengthMm, op.pitchMm, words)}
                onCommit={(lengthMm) => type({ ...tooth, lengthMm })}
              />
              <NumberField
                label={t('editor.tooth.blade')}
                value={tooth.widthMm}
                min={0.05}
                suffix={TOOL_UNIT}
                step={0.05}
                onCommit={(widthMm) => type({ ...tooth, widthMm })}
              />
              <NumberField
                label={t('editor.tooth.angle')}
                value={Math.abs(tooth.slantDeg)}
                min={0}
                step={1}
                suffix="°"
                precision={1}
                onCommit={(angle) =>
                  type({ ...tooth, slantDeg: tooth.slantDeg < 0 ? -angle : angle })
                }
              />
              {/* A div, not a label: the (?) inside would join the select's name. */}
              <div className="field">
                <span className="field-label">
                  <label htmlFor={leanId}>{t('editor.tooth.lean')}</label>
                  {/* No check that stacked pieces' slits cross: that needs layers (D28). */}
                  <HelpTip text={t('editor.tooth.stacked')} />
                </span>
                <span className="field-input">
                  <Select
                    id={leanId}
                    testId="tooth-lean"
                    label={t('editor.tooth.lean')}
                    value={tooth.slantDeg < 0 ? 'inverse' : 'standard'}
                    options={(['standard', 'inverse'] as const).map((lean) => ({
                      value: lean,
                      label: t(`editor.tooth.${lean}`),
                    }))}
                    onChange={(lean) => {
                      const angle = Math.abs(tooth.slantDeg);
                      type({ ...tooth, slantDeg: lean === 'inverse' ? -angle : angle });
                    }}
                  />
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Spacing against the pitch in one line, with its glyph — the shape says it as
 * well as the words (R-05): a check when it matches; which way it went when it
 * does not; the warning glyph only when Problems warns about this set too
 * (`spacingGlyph`).
 */
function SpacingLine({
  spacingMm,
  pitchMm,
  reported,
}: {
  spacingMm: number;
  pitchMm: number;
  reported: Severity | undefined;
}) {
  const { t } = useI18n();
  const check = spacingAgainstPitch(spacingMm, pitchMm);
  const glyph = spacingGlyph(check, reported);
  return (
    <p
      className="spacing-line"
      data-testid="spacing-line"
      data-check={check.kind}
      data-glyph={glyph}
    >
      {glyph === 'check' ? (
        <Icon of="check" size={14} />
      ) : glyph === 'stretched' ? (
        <Icon of="stretched" size={14} />
      ) : glyph === 'squeezed' ? (
        <Icon of="squeezed" size={14} />
      ) : (
        <SeverityGlyph severity={glyph} />
      )}
      {describeSpacing(check, t)}
    </p>
  );
}
