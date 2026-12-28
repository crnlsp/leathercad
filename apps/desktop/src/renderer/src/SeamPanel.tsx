import { removeSeam, removeSeamRefusal, type DocumentStore } from '@leathercad/document';
import {
  seamVerdict,
  type Project,
  type Seam,
  type SeamAnchor,
  type SeamMarks,
  type SeamSide,
} from '@leathercad/domain';
import { useEffect, useRef } from 'react';

import { useCornerFocus } from './cornerFocus.js';
import { written } from '../../shared/lengths.js';
import { GussetFields } from './GussetFields.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { NumberField } from './NumberField.js';
import { describeProblem } from './problemText.js';
import { SeverityGlyph } from './SeverityGlyph.js';
import {
  asPreviewed,
  seamStretchName,
  defaultSide,
  holeSets,
  seamAnchors,
  stretchChoices,
  type SeamWorkflow,
} from './seams.js';
import { Select } from './Select.js';
import { Tile, Tiles } from './Tiles.js';

/** One reading shared by Properties, the live preview and the selection bar. */
export function SeamReading({ project, seam }: { project: Project; seam: Seam }) {
  const { t } = useI18n();
  const verdict = seamVerdict(project, seam);
  if (!verdict.ok)
    return (
      <span className="seam-verdict" data-testid="seam-verdict">
        <SeverityGlyph severity="error" /> {describeProblem(verdict.problem, t)}
      </span>
    );
  return (
    <span className="seam-verdict" data-testid="seam-verdict" data-severity={verdict.severity}>
      {verdict.severity !== 'info' && <SeverityGlyph severity={verdict.severity} />}
      {t('seams.verdict', {
        a: verdict.countA,
        b: verdict.countB,
        relation: verdict.countA === verdict.countB ? '=' : '≠',
        drift: written(verdict.driftMm),
      })}
    </span>
  );
}

export function SeamPanel({
  store,
  project,
  selected,
  workflow,
  draft,
  onHighlight,
}: {
  store: DocumentStore;
  project: Project;
  selected: ReadonlySet<string>;
  workflow: SeamWorkflow;
  draft: ReturnType<SeamWorkflow['snapshot']>;
  onHighlight: (id: string) => void;
}) {
  const { t } = useI18n();
  const panel = useRef<HTMLElement>(null);
  const draftId = draft?.seam.id;
  useEffect(() => {
    if (draftId !== undefined) {
      panel.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
    }
  }, [draftId]);
  const sets = holeSets(project);
  const seams = (project.seams ?? []).filter(
    (s) =>
      selected.has(s.a.holeSetId) ||
      selected.has(s.b.holeSetId) ||
      !sets.some((h) => h.feature.id === s.a.holeSetId || h.feature.id === s.b.holeSetId),
  );
  if (draft === null && seams.length === 0) return null;
  const name = (side: SeamSide) =>
    sets.find((h) => h.feature.id === side.holeSetId)?.part.name ?? t('seams.missing');
  // What the preview made of it: an edit can take the gusset off with its piece (9.1c).
  const sewn = draft === null ? null : asPreviewed(project, draft.seam);
  const verdict = sewn === null ? null : seamVerdict(project, sewn);
  return (
    <section
      ref={panel}
      className="panel-group"
      data-testid="seam-panel"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && draft !== null) {
          event.stopPropagation();
          workflow.cancel();
        }
      }}
    >
      <h3 className="panel-heading">{t('seams.title')}</h3>
      {draft !== null ? (
        <>
          {(['a', 'b'] as const).map((key) => (
            <SeamSideFields
              key={key}
              project={project}
              side={draft.seam[key]}
              label={t(key === 'a' ? 'seams.sideA' : 'seams.sideB')}
              canFollow={draft.seam[key === 'a' ? 'b' : 'a'].stretch.kind !== 'from'}
              onChange={(side) => workflow.update({ ...draft.seam, [key]: side })}
            />
          ))}
          <div className="cells">
            <SeamMarksFields
              marks={draft.seam.marks}
              onChange={(marks) => {
                const { marks: _, ...rest } = draft.seam;
                workflow.update(marks === undefined ? rest : { ...rest, marks });
              }}
            />
            <p aria-live="polite">
              <SeamReading project={project} seam={asPreviewed(project, draft.seam)} />
            </p>
            {verdict?.ok === true && (
              <p className="panel-note" data-testid="seam-lengths">
                {t('seams.lengths', {
                  a: written(verdict.lengthA),
                  b: written(verdict.lengthB),
                  pair: verdict.worstPair ?? 0,
                })}
              </p>
            )}
          </div>
          <Tiles>
            <Tile
              testId="seam-commit"
              icon={<Icon of="spool" size={18} />}
              reason={verdict?.ok === false ? verdict.problem : null}
              onClick={() => workflow.commit()}
            >
              {t(draft.editing ? 'seams.save' : 'seams.sew')}
            </Tile>
            <Tile
              testId="seam-cancel"
              icon={<Icon of="close" size={18} />}
              onClick={() => workflow.cancel()}
            >
              {t('seams.cancel')}
            </Tile>
          </Tiles>
        </>
      ) : (
        <>
          {seams.map((seam) => (
            <div className="seam-row" key={seam.id} data-testid="seam-row">
              <div className="cells">
                {/* Each piece by its name, over the stretch of it that is sewn. */}
                {([seam.a, seam.b] as const).map((side, index) => (
                  <div className="readout" key={index}>
                    <span>{name(side)}</span>
                    <b className="readout-words">{seamStretchName(side.stretch, t)}</b>
                  </div>
                ))}
                <div className="readout wide">
                  <span>{t('properties.result')}</span>
                  <b className="readout-words">
                    <SeamReading project={project} seam={seam} />
                  </b>
                </div>
                {seam.marks !== undefined && (
                  <div className="readout wide">
                    <span>{t('seams.marks')}</span>
                    <b className="readout-words" data-testid="seam-marked">
                      {seam.marks.kind === 'ends'
                        ? t('seams.marksEnds')
                        : t('seams.markedEvery', { count: seam.marks.n })}
                    </b>
                  </div>
                )}
                <GussetFields
                  project={project}
                  seam={seam}
                  names={{ a: name(seam.a), b: name(seam.b) }}
                  dispatch={(command) => store.dispatch(command)}
                />
              </div>
              <Tiles>
                <Tile
                  testId="seam-show"
                  icon={<Icon of="visible" size={18} />}
                  onClick={() => onHighlight(seam.id)}
                >
                  {t('seams.show')}
                </Tile>
                <Tile
                  testId="seam-edit"
                  icon={<Icon of="rename" size={18} />}
                  onClick={() => workflow.open(seam, true)}
                >
                  {t('seams.edit')}
                </Tile>
                <Tile
                  testId="seam-unsew"
                  icon={<Icon of="scissors" size={18} />}
                  reason={removeSeamRefusal(project, seam.id)}
                  onClick={() => store.dispatch(removeSeam(seam.id))}
                >
                  {t('seams.unsew')}
                </Tile>
              </Tiles>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

/** Which paired holes print a mark on both pieces (9.13); previewed with the seam. */
function SeamMarksFields({
  marks,
  onChange,
}: {
  marks: SeamMarks | undefined;
  onChange: (marks: SeamMarks | undefined) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <div className="field">
        <span className="field-label">{t('seams.marks')}</span>
        <Select
          testId="seam-marks"
          label={t('seams.marks')}
          value={marks?.kind ?? 'none'}
          options={[
            { value: 'none', label: t('seams.marksNone') },
            { value: 'ends', label: t('seams.marksEnds') },
            { value: 'every', label: t('seams.marksEvery') },
          ]}
          onChange={(kind) =>
            onChange(
              kind === 'ends'
                ? { kind: 'ends' }
                : kind === 'every'
                  ? { kind: 'every', n: MARKS_STEP }
                  : undefined,
            )
          }
        />
      </div>
      {marks?.kind === 'every' && (
        <NumberField
          label={t('seams.marksStep')}
          value={marks.n}
          suffix={t('seams.marksStepSuffix')}
          min={1}
          precision={0}
          onCommit={(n) => onChange({ kind: 'every', n: Math.max(1, Math.round(n)) })}
        />
      )}
    </>
  );
}

/** The step offered first: the board numbers every fifth pair while a seam is shown. */
const MARKS_STEP = 5;

function SeamSideFields({
  project,
  side,
  label,
  canFollow,
  onChange,
}: {
  project: Project;
  side: SeamSide;
  label: string;
  canFollow: boolean;
  onChange: (side: SeamSide) => void;
}) {
  const { t } = useI18n();
  // The board numbers the corners these fields name while one has focus (Q48).
  const focus = useCornerFocus(side.holeSetId);
  const choices = stretchChoices(project, side.holeSetId);
  const anchors = seamAnchors(project, side.holeSetId);
  const sets = holeSets(project);
  const selected = choices.findIndex(
    (c) => JSON.stringify(c.stretch) === JSON.stringify(side.stretch),
  );
  const stretch = side.stretch;
  const anchorLabel = (a: SeamAnchor) =>
    typeof a === 'number' ? t('seams.corner', { number: a + 1 }) : t(`seams.${a}`);
  const anchorField = (
    value: SeamAnchor,
    fieldLabel: string,
    change: (anchor: SeamAnchor) => void,
  ) => (
    <div className="field">
      <span className="field-label">{fieldLabel}</span>
      <Select
        label={fieldLabel}
        value={String(value)}
        {...focus}
        options={(anchors.includes(value) ? anchors : [value, ...anchors]).map((a) => ({
          value: String(a),
          label: anchorLabel(a),
        }))}
        onChange={(picked) => {
          const chosen = anchors.find((a) => String(a) === picked);
          if (chosen !== undefined) change(chosen);
        }}
      />
    </div>
  );
  return (
    <fieldset className="seam-side" data-testid="seam-side">
      <legend>{label}</legend>
      <div className="cells">
        <div className="field">
          <span className="field-label">{t('seams.holes')}</span>
          <Select
            testId="seam-holes"
            label={t('seams.holes')}
            value={side.holeSetId}
            options={[
              ...(sets.some((h) => h.feature.id === side.holeSetId)
                ? []
                : [{ value: side.holeSetId, label: t('seams.missing') }]),
              ...sets.map(({ part, feature }) => ({
                value: feature.id,
                label: `${part.name} › ${feature.name}`,
              })),
            ]}
            onChange={(holeSetId) => onChange({ ...side, ...defaultSide(project, holeSetId) })}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('seams.where')}</span>
          <Select
            testId="seam-where"
            label={t('seams.where')}
            value={selected < 0 ? stretch.kind : String(selected)}
            {...focus}
            options={[
              ...choices.map((choice, i) => ({
                value: String(i),
                label: t('seams.run', {
                  name: seamStretchName(choice.stretch, t),
                  length: written(choice.lengthMm ?? 0),
                  count: choice.count ?? 0,
                }),
              })),
              { value: 'between', label: t('seams.customBetween') },
              { value: 'from', label: t('seams.customFrom'), disabled: !canFollow },
            ]}
            onChange={(value) => {
              const first = anchors[0] ?? 'start';
              const next =
                value === 'from'
                  ? ({ kind: 'from', anchor: first, toward: 'next' } as const)
                  : value === 'between'
                    ? ({
                        kind: 'between',
                        fromAnchor: first,
                        toAnchor: anchors.at(-1) ?? 'end',
                      } as const)
                    : choices[Number(value)]?.stretch;
              if (next !== undefined) onChange({ ...side, stretch: next });
            }}
          />
        </div>
        {stretch.kind === 'between' && (
          <>
            {anchorField(stretch.fromAnchor, t('seams.fromAnchor'), (anchor) =>
              onChange({ ...side, stretch: { ...stretch, fromAnchor: anchor } }),
            )}
            {anchorField(stretch.toAnchor, t('seams.toAnchor'), (anchor) =>
              onChange({ ...side, stretch: { ...stretch, toAnchor: anchor } }),
            )}
          </>
        )}
        {stretch.kind === 'from' && (
          <>
            {anchorField(stretch.anchor, t('seams.fromAnchor'), (anchor) =>
              onChange({ ...side, stretch: { ...stretch, anchor } }),
            )}
            <div className="field">
              <span className="field-label">{t('seams.direction')}</span>
              <Select
                label={t('seams.direction')}
                value={stretch.toward}
                options={[
                  { value: 'next', label: t('seams.next') },
                  { value: 'previous', label: t('seams.previous') },
                ]}
                onChange={(toward) => onChange({ ...side, stretch: { ...stretch, toward } })}
              />
            </div>
          </>
        )}
      </div>
    </fieldset>
  );
}
