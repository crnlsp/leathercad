import {
  type DocumentStore,
  addHoleRow,
  addSkiveBand,
  addOverallSize,
  allowanceRefusal,
  deleteRefusal,
  flipFeatures,
  flipRefusal,
  foldMirrorRefusal,
  mirrorAcrossFold,
  mirrorAxisFor,
  mirrorFeatures,
  mirrorRefusal,
  renameFeature,
  setSource,
  setPartName,
  setPartGrain,
  setPartThickness,
  setPartMirroredPair,
  setPartQuantity,
  selectedFeatureIds,
} from '@leathercad/document';
import type { Diagnostic, Feature, Part, Project } from '@leathercad/domain';
import type { FlipAxis, MirrorDirection } from '@leathercad/document';
import type { SizeDraft } from '@leathercad/editor';
import { PathOps } from '@leathercad/geometry';
import { followRefusal, isHolesAlongALine, type ResolvedFeature } from '@leathercad/domain';
import { dimensionNumber } from '@leathercad/render';
import { useId, type ReactNode } from 'react';

import { PocketReading } from './PocketReading.js';
import { PocketRequirementEditor } from './PocketRequirementEditor.js';
import { outlineOf } from './pocketRequirement.js';
import type { Translate } from '../../shared/i18n.js';
import { THICKNESS_UNIT, reading, typed } from '../../shared/lengths.js';
import { pieceArea } from './areaText.js';
import { useI18n } from './i18n.js';
import { KeyCap, useKeysInSentences } from './keyCaps.js';
import { MARGIN_MIN_MM, MARGIN_STEP_MM, type MakerTools } from './irons.js';
import { allowanceCommand, derive, holesCommand, stitchLineCommand } from './nextSteps.js';
import { NumberField } from './NumberField.js';
import { HelpTip } from './Tooltip.js';
import { GuidesPanel } from './GuidesPanel.js';
import { ArrangePanel, PositionFields } from './ArrangePanel.js';
import { ProblemSection } from './ProblemSection.js';
import { ProductionSummary } from './ProductionSummary.js';
import { jobTotals, selectedCount, trailOf } from './propertyFacts.js';
import { manySelectedText } from './selectionWords.js';
import { ReasonedButton, ReasonedRow, type ReasonedButtonProps } from './ReasonedButton.js';
import { resolvedFor } from './sheets.js';
import { FeatureEditor } from './featureEditors/index.js';
import { FLIP_ICON, MIRROR_ICON } from './icons/arrange.js';
import { Icon } from './icons/Icon.js';
import { FeatureMark, MarkOf } from './icons/marks.js';
import { Select } from './Select.js';

/**
 * Exact numeric editing for whatever is selected.
 *
 * The reason to build a leathercraft CAD tool rather than use a vector editor:
 * a panel is 105 mm because you typed 105, not because you dragged carefully.
 */
export function PropertyPanel({
  store,
  project,
  selected,
  selectedParts,
  diagnostics,
  nextId,
  requestDelete,
  requestDeletePart,
  tools,
  onTools,
  drawingPiece = false,
  guidesMode = false,
  sizing = null,
  toggle,
  seamPanel,
}: {
  seamPanel?: ReactNode;
  store: DocumentStore;
  project: Project;
  selected: ReadonlySet<string>;
  /** Parts picked by their headings (Q29): shown as the part, not as nothing. */
  selectedParts: ReadonlySet<string>;
  /** The one diagnostic list, filtered here to what is selected (X7). */
  diagnostics: readonly Diagnostic[];
  nextId: () => string;
  /** Deletes at once, or asks about dependents first (ADR 0009). */
  requestDelete: (ids: readonly string[]) => void;
  /** The same for a whole part, picked by its heading. */
  requestDeletePart: (partId: string) => void;
  /** The maker's irons and starting values, from Settings › My tools (U.13). */
  tools: MakerTools;
  /** Changes My tools — the same preferences Settings writes, so there is one source (U.18). */
  onTools: (changes: Partial<MakerTools>) => void;
  /** A Draw tool is out that makes a new piece: an outline, or a stitch line with its allowance (U.18). */
  drawingPiece?: boolean;
  guidesMode?: boolean;
  /** The rectangle being drawn, while one is (U.16): its sizes, as the chips on the board show them. */
  sizing?: SizeDraft | null;
  /** Its fold (U.5), at the end of the header's first row. */
  toggle?: ReactNode;
}) {
  const { t, length } = useI18n();
  const keys = useKeysInSentences();
  const found = findSelected(project, selected);
  const parts = selected.size === 0 ? project.parts.filter((p) => selectedParts.has(p.id)) : [];

  if (parts.length === 1) {
    return (
      <PartProperties
        store={store}
        project={project}
        seamPanel={seamPanel}
        part={parts[0]!}
        diagnostics={diagnostics}
        requestDeletePart={requestDeletePart}
        toggle={toggle}
      />
    );
  }

  if (found === null) {
    return (
      <aside
        className="panel properties"
        tabIndex={-1}
        data-testid="property-panel"
        aria-label={t('properties.title')}
      >
        <header className="panel-header">
          <h2 className="header-name panel-label">{t('properties.title')}</h2>
          {toggle}
        </header>
        {seamPanel}
        <p className="panel-empty">
          {store.getState().selection.guide !== undefined
            ? t('guides.selected')
            : selected.size > 1 || parts.length > 1
              ? manySelectedText(selectedCount(project, selected, selectedParts), t)
              : t('properties.nothingSelected', keys)}
        </p>
        {(selected.size > 1 || parts.length > 1) && (
          <ArrangePanel
            store={store}
            project={project}
            ids={selectedFeatureIds(project, store.getState().selection)}
          />
        )}
        {selected.size === 0 &&
          parts.length === 0 &&
          (guidesMode || (project.guides?.length ?? 0) > 0) && (
            <GuidesPanel store={store} project={project} nextId={nextId} />
          )}
        {sizing !== null && selected.size === 0 && (
          <section className="panel-section" data-testid="drawing-sizes">
            <div className="panel-heading">{t('properties.drawing')}</div>
            {(
              [
                ['width', t('editor.width'), sizing.width],
                ['height', t('editor.height'), sizing.height],
                ['corner', t('toolOptions.cornerRadius'), sizing.corner],
              ] as const
            ).map(([name, label, value]) => (
              <div className="readout" key={name}>
                <span>{label}</span>
                <b data-testid={`drawing-${name}`}>{length(typed(value))}</b>
              </div>
            ))}
          </section>
        )}
        {drawingPiece && selected.size === 0 && parts.length === 0 && (
          <AfterTheOutline tools={tools} onTools={onTools} />
        )}
        {sizing === null &&
          selected.size === 0 &&
          parts.length === 0 &&
          project.parts.length > 0 && (
            <>
              <JobTotals project={project} />
              <ProductionSummary project={project} />
            </>
          )}
      </aside>
    );
  }

  const { part, feature } = found;
  const problems = diagnostics.filter((d) => d.featureId === feature.id);
  const resolved = resolvedFor(project)
    .parts.flatMap((p) => p.features)
    .find((entry) => entry.feature.id === feature.id);
  // The piece is its outline (Q28): selecting it is selecting the piece, so
  // its name and how many to cut are asked here and nowhere else (R-05).
  const isOutline = feature.kind === 'cut-contour' && feature.role === 'outer';

  /*
    R-05's order, the order of the work: what it is made of and what that came
    out as; then what it is called and what it follows; then what to make
    from it next; then arranging it; and deleting it last, alone at the foot.
  */
  return (
    <aside
      className="panel properties"
      tabIndex={-1}
      data-testid="property-panel"
      aria-label={t('properties.title')}
    >
      {/*
        What is selected stays in view however far the fields scroll: its mark,
        its name and what it is (UI Foundations §7.1) — named by the same mark
        the parts tree uses (F.6) — and under it, where it is: the piece, how
        many are cut, and the chain it follows.
      */}
      <header className="panel-header" data-testid="property-header">
        <span className="panel-label">{t('properties.title')}</span>
        <MarkOf feature={feature} />
        <h2 className="header-name">{feature.name}</h2>
        {isMirrored(feature) && (
          // So a selected counterpart never reads as an ordinary independent
          // feature. What it *is* belongs beside its name, not three fields
          // down.
          <span className="badge" data-testid="mirrored-badge">
            {t('properties.mirrors')}
          </span>
        )}
        {feature.locked && (
          <span className="badge" data-testid="locked-badge">
            {t('properties.locked')}
          </span>
        )}
        {toggle}
        <p className="header-trail" data-testid="property-trail">
          {[
            t('properties.where', { part: part.name, quantity: part.quantity }),
            ...trailOf(project, feature),
            t(`featureKind.${kindOf(feature)}`),
          ].join(' › ')}
        </p>
      </header>

      {seamPanel}
      <div className="panel-group">
        {/*
          A `fieldset` rather than a `disabled` on each control: every field in
          here, and every field a later editor adds, is disabled by the fact of
          the lock rather than by remembering to ask. Without it the panel
          offers a width box on a locked outline, the user types 120, presses
          Enter, and nothing happens with nothing said (S7, X1).
        */}
        <fieldset className="field-group" disabled={feature.locked}>
          {feature.locked && (
            <p className="panel-note" data-testid="locked-note">
              {t('properties.lockedNote')}
            </p>
          )}
          <FeatureEditor
            store={store}
            feature={feature}
            holes={resolved?.ok === true ? resolved.holes : undefined}
            lineIsOpen={resolved?.ok === true && !resolved.path.closed}
            spacingReported={
              problems.find((d) => d.problem.code === 'HOLE_SPACING_DEVIATION')?.severity
            }
            irons={tools.irons}
          />
        </fieldset>

        {resolved?.ok === true && (
          <Measured project={project} feature={feature} resolved={resolved} />
        )}

        {resolved?.ok === true && feature.kind === 'stitch-hole-set' && (
          <PocketReading path={resolved.path} />
        )}
        {resolved !== undefined && feature.kind === 'stitch-line' && (
          // What it holds is the stitch line's, so it is said here and not on its holes;
          // and while the line fails to build, it is still shown, to be seen and taken away (L3).
          <PocketReading
            path={resolved.ok ? resolved.path : null}
            stated={feature.holds !== undefined}
          >
            <PocketRequirementEditor
              store={store}
              feature={feature}
              piece={part.name}
              path={resolved.ok ? resolved.path : null}
              outline={outlineOf(resolvedFor(project).parts.find((p) => p.part.id === part.id))}
              makerEaseMm={tools.pocketEaseMm}
            />
          </PocketReading>
        )}

        <ProblemSection
          store={store}
          diagnostics={diagnostics}
          project={project}
          of={(d) => d.featureId === feature.id}
          testId="feature-problems"
          showWhere={false}
        />
      </div>

      <div className="panel-group" data-testid="property-identity">
        <fieldset className="field-group" disabled={feature.locked}>
          <label className="field">
            <span className="field-label">{t('properties.name')}</span>
            <span className="field-input">
              <input
                type="text"
                value={feature.name}
                onChange={(event) => store.dispatch(renameFeature(feature.id, event.target.value))}
              />
            </span>
          </label>

          {feature.source.kind === 'derived' && (
            <FollowsField store={store} project={project} feature={feature} />
          )}

          {feature.frozenFrom !== undefined && (
            <p className="panel-note" data-testid="frozen-note">
              {t('properties.frozenNote', { source: feature.frozenFrom })}
            </p>
          )}

          {feature.kind !== 'text-label' &&
            feature.source.kind === 'derived' &&
            feature.source.op.type === 'mirror' && (
              /*
                The relationship, stated rather than discovered. A maker who
                moves the original and watches the counterpart go the *other*
                way needs to know that before it happens, not after — the
                mirror line is fixed, which is what makes the pair
                predictable. The axis and glide themselves are never shown:
                "where it is" is said by dragging it.
              */
              <p className="panel-note" data-testid="mirror-note">
                {/* One word per relationship (F.1): Mirrors, and Mirrors … across. */}
                {feature.source.op.axis.kind === 'fold'
                  ? t('properties.mirrorFoldNote', {
                      source: sourceNameOf(project, feature.source.sourceId, t),
                      fold: sourceNameOf(project, feature.source.op.axis.foldId, t),
                    })
                  : t('properties.mirrorLineNote', {
                      source: sourceNameOf(project, feature.source.sourceId, t),
                    })}
              </p>
            )}
        </fieldset>

        {isOutline && <PartFields store={store} part={part} underOutline />}
      </div>

      <DeriveActions
        store={store}
        project={project}
        part={part}
        feature={feature}
        nextId={nextId}
        tools={tools}
      />

      <section className="panel-group arrange" data-testid="arrange">
        <div className="panel-heading">{t('properties.arrange')}</div>
        <PositionFields store={store} project={project} ids={[feature.id]} />
        {/*
          Flipping the piece itself, about its own centre — it stays where it
          is and faces the other way, and nothing is linked afterwards. Asked
          before the gesture is offered, from the same query the command
          checks, so a button that would do nothing says why instead (X1).
        */}
        <ReasonedRow
          label={t('properties.flipLabel')}
          buttons={[
            flipButton(store, project, [feature.id], 'horizontal', t),
            flipButton(store, project, [feature.id], 'vertical', t),
          ]}
        />
        {/*
          Mirror is the other thing entirely: flip changes this piece, mirror
          makes a counterpart that stays matched to it (ADR 0012). Side by side
          because that is where the maker looks for both, and named differently
          because they are not variants of each other. Across fold is the only
          one that keeps following something, so it carries its words.
        */}
        <ReasonedRow
          label={t('properties.mirrorLabel')}
          help={t(`properties.mirrorNote.${isOutline ? 'piece' : 'counterpart'}`)}
          buttons={[
            mirrorButton(store, project, feature, 'horizontal', nextId, t),
            mirrorButton(store, project, feature, 'vertical', nextId, t),
            ...foldMirrorButton(store, project, part, feature, nextId, t),
          ]}
        />
      </section>

      {/*
        Asked here too, and for the same reason as the flips: without it a
        locked feature with dependents opens the delete dialog, the user
        answers "delete them too", and nothing happens — a question asked
        about something that was never going to be allowed.
      */}
      <DeleteFooter
        testId="delete-feature"
        reason={deleteRefusal(project, [feature.id])}
        onClick={() => requestDelete([feature.id])}
      >
        {t('actions.delete')}
      </DeleteFooter>
    </aside>
  );
}

/**
 * The job, with nothing selected (R-05, the spec's §7 question 4): its name and
 * the sheets to print, "2 · A4, portrait". What to cut and punch is the
 * Summary's, under it.
 */
function JobTotals({ project }: { project: Project }) {
  const { t } = useI18n();
  const job = jobTotals(project);
  const paper = {
    paper: job.paper,
    orientation: t(`sheets.orientation.${job.orientation}`),
  };

  return (
    <section className="panel-group job" data-testid="job-totals">
      <div className="panel-heading">
        {project.name.trim() === '' ? t('app.untitled') : project.name}
      </div>
      <div className="job-row" data-testid="job-sheets">
        <span className="field-label">{t('properties.job.sheets')}</span>
        <span className="job-value">
          <b>{job.sheets}</b>
          <span className="job-detail">
            {' · '}
            {t(
              job.scaleCheckOnly ? 'properties.job.scaleCheckOnly' : 'properties.job.paper',
              paper,
            )}
          </span>
        </span>
      </div>
    </section>
  );
}

/**
 * A part's own fields: what it is called and how many to cut.
 *
 * Under an outline (`underOutline`) they follow the outline's own Name, so the
 * piece's is labelled *Piece* and the heading goes: two fields both called
 * Name, one renaming the outline and one the piece, invite typing into the
 * wrong one.
 */
function PartFields({
  store,
  part,
  underOutline = false,
}: {
  store: DocumentStore;
  part: Part;
  underOutline?: boolean;
}) {
  const { t } = useI18n();
  const pairId = useId();
  return (
    <section className="panel-section">
      {!underOutline && <div className="panel-heading">{t('properties.part')}</div>}
      <label className="field">
        <span className="field-label">
          {underOutline ? t('properties.piece') : t('properties.name')}
        </span>
        <span className="field-input">
          <input
            type="text"
            data-testid="part-name"
            value={part.name}
            onChange={(event) => store.dispatch(setPartName(part.id, event.target.value))}
          />
        </span>
      </label>
      <NumberField
        label={t('properties.cut')}
        value={part.quantity}
        suffix={t('properties.cutSuffix')}
        accessibleName={t('properties.cutName')}
        min={1}
        precision={0}
        onCommit={(value) => store.dispatch(setPartQuantity(part.id, value))}
      />
      {/* A div, not a label: the (?) inside would join the box's name. */}
      <div className="field">
        <span className="field-label">
          <label htmlFor={pairId}>{t('properties.mirroredPair')}</label>
          <HelpTip text={t('properties.mirroredPairNote')} />
        </span>
        <input
          id={pairId}
          type="checkbox"
          data-testid="part-mirrored-pair"
          checked={part.mirroredPair === true}
          onChange={(event) => store.dispatch(setPartMirroredPair(part.id, event.target.checked))}
        />
      </div>
      {/* Which way the grain runs (9.22): an angle, or blank for not said. */}
      <NumberField
        label={t('properties.grain')}
        value={part.grainDeg ?? null}
        suffix="°"
        accessibleName={t('properties.grainName')}
        placeholder={t('properties.grainNotSaid')}
        precision={1}
        onCommit={(value) => store.dispatch(setPartGrain(part.id, value))}
        onClear={() => store.dispatch(setPartGrain(part.id, null))}
      />
      {/* How thick its leather is (9.1a, E1), or blank for not said: a fold's allowance reads it. */}
      <NumberField
        label={t('editor.thickness')}
        value={part.leatherThicknessMm ?? null}
        accessibleName={t('properties.thicknessName')}
        placeholder={t('editor.notSet')}
        // Leather has thickness: none is said by clearing the field, not by 0.
        min={0.1}
        step={0.2}
        suffix={THICKNESS_UNIT}
        onCommit={(value) => store.dispatch(setPartThickness(part.id, value))}
        onClear={() => store.dispatch(setPartThickness(part.id, null))}
      />
    </section>
  );
}

/**
 * A part picked by its heading (Q29): the piece itself, not "nothing
 * selected". What a maker asks of a piece — its name, how many to cut, how
 * big it is, what is wrong with it — and what can be done to it whole.
 */
function PartProperties({
  store,
  project,
  part,
  diagnostics,
  requestDeletePart,
  toggle,
  seamPanel,
}: {
  seamPanel?: ReactNode;
  store: DocumentStore;
  project: Project;
  part: Part;
  diagnostics: readonly Diagnostic[];
  requestDeletePart: (partId: string) => void;
  toggle: ReactNode;
}) {
  const { t } = useI18n();
  const ids = part.features.map((feature) => feature.id);
  const outline = part.features.find(
    (feature) => feature.kind === 'cut-contour' && feature.role === 'outer',
  );
  const resolved =
    outline === undefined
      ? undefined
      : resolvedFor(project)
          .parts.flatMap((p) => p.features)
          .find((entry) => entry.feature.id === outline.id);
  const problems = diagnostics.filter((d) => d.partId === part.id);
  // The piece's size is its outline's: the leather it takes.
  const measured = outline !== undefined && resolved?.ok === true;

  // The feature panel's order (R-05): what it came out as, what it is
  // called, arranging it, and deleting it last.
  return (
    <aside
      className="panel properties"
      tabIndex={-1}
      data-testid="property-panel"
      aria-label={t('properties.title')}
    >
      <header className="panel-header" data-testid="property-header">
        <span className="panel-label">{t('properties.title')}</span>
        <FeatureMark mark="piece" />
        <h2 className="header-name">{part.name}</h2>
        {toggle}
      </header>

      {seamPanel}
      {(measured || problems.length > 0) && (
        <div className="panel-group">
          {measured && <Measured project={project} feature={outline} resolved={resolved} />}
          <ProblemSection
            store={store}
            diagnostics={diagnostics}
            project={project}
            of={(d) => d.partId === part.id}
            testId="part-problems"
          />
        </div>
      )}

      <div className="panel-group">
        <PartFields store={store} part={part} />
      </div>

      {ids.length > 0 && (
        <section className="panel-group arrange" data-testid="arrange">
          <div className="panel-heading">{t('properties.arrange')}</div>
          <PositionFields store={store} project={project} ids={ids} />
          <ReasonedRow
            label={t('properties.flipLabel')}
            buttons={[
              flipButton(store, project, ids, 'horizontal', t),
              flipButton(store, project, ids, 'vertical', t),
            ]}
          />
        </section>
      )}

      <DeleteFooter
        testId="delete-part"
        reason={deleteRefusal(project, ids)}
        onClick={() => requestDeletePart(part.id)}
      >
        {t('actions.deletePart')}
      </DeleteFooter>
    </aside>
  );
}

/** Whether this feature is a mirrored counterpart of another. */
function isMirrored(feature: Feature): boolean {
  return (
    feature.kind !== 'text-label' &&
    feature.source.kind === 'derived' &&
    feature.source.op.type === 'mirror'
  );
}

/** What a feature follows, by name, for the sentence that explains a mirror. */
function sourceNameOf(project: Project, sourceId: string, t: Translate): string {
  const found = project.parts.flatMap((part) => part.features).find((f) => f.id === sourceId);
  return found?.name ?? t('properties.itsOriginal');
}

/** A counterpart that stays matched, or saying why one cannot be made. */
function mirrorButton(
  store: DocumentStore,
  project: Project,
  feature: Feature,
  axis: MirrorDirection,
  nextId: () => string,
  t: Translate,
): ReasonedButtonProps {
  const horizontal = axis === 'horizontal';
  // An outline is the piece itself: its counterpart is a second piece, so it
  // goes into a part of its own (a piece of leather has one edge).
  const wholePiece = feature.kind === 'cut-contour' && feature.role === 'outer';
  return {
    testId: horizontal ? 'mirror-horizontal' : 'mirror-vertical',
    reason: mirrorRefusal(project, [feature.id], axis),
    hint: t(`properties.mirrorHint.${wholePiece ? 'piece' : 'counterpart'}.${axis}`),
    onClick: () => {
      const placement = mirrorAxisFor(project, [feature.id], axis);
      if (placement === null) return;
      const id = nextId();
      store.dispatch(mirrorFeatures([feature.id], [id], placement, [nextId()]));
      store.select([id]);
    },
    label: t(`properties.mirror.${axis}`),
    children: <Icon of={MIRROR_ICON[axis]} />,
  };
}

/**
 * Folding a feature across a fold line — the symmetry that keeps working.
 *
 * Offered only when the part has **exactly one** fold line, and named after
 * it, because the fold is an explicit dependency and never a guess: a mirror
 * about the wrong crease is not visibly wrong until the leather is cut. With
 * several folds the maker has to say which, which is 4.8b's selection path
 * rather than this shortcut. In Mirror's row, so its reason joins theirs.
 */
function foldMirrorButton(
  store: DocumentStore,
  project: Project,
  part: Part,
  feature: Feature,
  nextId: () => string,
  t: Translate,
): ReasonedButtonProps[] {
  const folds = part.features.filter((candidate) => candidate.kind === 'fold-line');
  if (folds.length !== 1) return [];

  const fold = folds[0]!;

  return [
    {
      testId: 'mirror-across-fold',
      reason: foldMirrorRefusal(project, [feature.id], fold.id),
      hint: t('properties.foldMirrorHint', { fold: fold.name }),
      onClick: () => {
        const id = nextId();
        store.dispatch(mirrorAcrossFold([feature.id], [id], fold.id));
        store.select([id]);
      },
      // "Across fold" beside the row's "Mirror"; named in full, which holds
      // the words it shows.
      label: t('properties.foldMirror'),
      children: (
        <>
          <FeatureMark mark="mirror-across-fold" />
          {t('properties.foldMirrorLabel')}
        </>
      ),
    },
  ];
}

/**
 * Removing the piece or the feature, or saying why it cannot be removed —
 * alone in a footer under a rule, red, with its glyph and its key (R-05), and
 * in view however far the fields above it scroll. Deleting is one step of
 * undo, and asks first when something depends on it (ADR 0009).
 */
function DeleteFooter({
  testId,
  reason,
  onClick,
  children,
}: Pick<ReasonedButtonProps, 'testId' | 'reason' | 'onClick' | 'children'>) {
  return (
    <footer className="panel-footer">
      <ReasonedButton
        testId={testId}
        variant="destructive"
        // Over what the delete would take with it, as the command asks: a
        // locked stitch line behind this outline refuses it too, and a button
        // left enabled then did nothing (Q29).
        reason={reason}
        onClick={onClick}
      >
        <Icon of="delete" />
        {children}
        <span className="footer-key" aria-hidden>
          <KeyCap command="delete" />
        </span>
      </ReasonedButton>
    </footer>
  );
}

/** Mirroring the piece about its own centre, or saying why it cannot be. */
function flipButton(
  store: DocumentStore,
  project: Project,
  ids: readonly string[],
  axis: FlipAxis,
  t: Translate,
): ReasonedButtonProps {
  return {
    testId: axis === 'horizontal' ? 'flip-horizontal' : 'flip-vertical',
    reason: flipRefusal(project, ids, axis),
    hint: t(`properties.flipHint.${axis}`),
    onClick: () => store.dispatch(flipFeatures(ids, axis)),
    label: t(`properties.flip.${axis}`),
    children: <Icon of={FLIP_ICON[axis]} />,
  };
}

/**
 * What can be derived from what is selected.
 *
 * Actions, not modes: each one fires once and finishes, so by the tool
 * palette's own rule they belong here in the selection scope rather than in
 * the mode rail. They appear only where they mean something — you cannot put
 * holes on an outline, only on the stitch line that follows it, and a row of
 * punched holes goes on a marking line drawn for it (4.14). Between what
 * the selection is called and arranging it (R-05), in the order the work
 * goes: stitch line, holes, seam allowance (R-14).
 */
function DeriveActions({
  store,
  project,
  part,
  feature,
  nextId,
  tools,
}: {
  store: DocumentStore;
  project: Project;
  part: Part;
  feature: Feature;
  nextId: () => string;
  tools: MakerTools;
}) {
  const { t } = useI18n();
  if (feature.kind === 'cut-contour') {
    return (
      <div className="panel-group">
        <ReasonedButton
          testId="add-stitch-line"
          reason={null}
          hint={t('properties.addStitchLineHint')}
          // The maker's margin, from My tools (U.13): values come from the
          // maker's settings, never a constant here (D7, X8). The selection
          // bar's step runs the same (U.17).
          onClick={() =>
            derive(store, nextId, (id) => stitchLineCommand(part.id, feature.id, id, tools))
          }
        >
          {t('properties.addStitchLine')}
        </ReasonedButton>
        <ReasonedButton
          testId="add-skive-band"
          reason={null}
          hint={t('properties.addSkiveBandHint')}
          onClick={() => derive(store, nextId, (id) => addSkiveBand(part.id, id, feature.id))}
        >
          {t('properties.addSkiveBand')}
        </ReasonedButton>
        <ReasonedButton
          testId="add-overall-size"
          reason={null}
          hint={t('properties.addOverallSizeHint')}
          // Two dimensions in one step (Q15), both selected, as one is after
          // the Measure tool.
          onClick={() => {
            const width = nextId();
            const height = nextId();
            store.dispatch(addOverallSize(feature.id, width, height));
            store.select([width, height]);
          }}
        >
          {t('properties.addOverallSize')}
        </ReasonedButton>
      </div>
    );
  }

  if (feature.kind === 'stitch-line') {
    return (
      <div className="panel-group">
        <ReasonedButton
          testId="add-stitch-holes"
          reason={null}
          hint={t('properties.addHolesHint')}
          // Likewise the iron: the maker's default, its pitch and its name.
          onClick={() =>
            derive(store, nextId, (id) => holesCommand(part.id, feature.id, id, tools))
          }
        >
          {t('properties.addHoles')}
        </ReasonedButton>
        <AllowanceButton
          store={store}
          part={part}
          feature={feature}
          project={project}
          nextId={nextId}
          tools={tools}
        />
      </div>
    );
  }

  // Not along a skive band (9.21): its line is where the thinning stops, not
  // a line to punch along.
  if (
    feature.kind === 'marking-line' &&
    !(feature.source.kind === 'derived' && feature.source.op.type === 'skive-band')
  ) {
    return (
      <div className="panel-group">
        <ReasonedButton
          testId="add-hole-row"
          reason={null}
          hint={t('properties.addHoleRowHint')}
          onClick={() => derive(store, nextId, (id) => addHoleRow(part.id, id, feature.id))}
        >
          {t('properties.addHoleRow')}
        </ReasonedButton>
      </div>
    );
  }

  return null;
}

/**
 * Growing the cut edge outward from the stitching that defines it.
 *
 * Offered beside *Add holes* because it is the other thing a maker does to a
 * stitch line, and because drawing the stitching first and deciding on the
 * edge after is the common order — not every pocket starts life in *Stitch +
 * allowance* mode. It builds the identical derivation that mode does.
 */
function AllowanceButton({
  store,
  project,
  part,
  feature,
  nextId,
  tools,
}: {
  store: DocumentStore;
  project: Project;
  part: Part;
  feature: Feature;
  nextId: () => string;
  /** The maker's margin (U.13), which a seam allowance grows by too. */
  tools: MakerTools;
}) {
  const { t } = useI18n();
  return (
    <ReasonedButton
      testId="add-allowance"
      reason={allowanceRefusal(project, feature.id)}
      hint={t('properties.addAllowanceHint')}
      onClick={() =>
        derive(store, nextId, (id) => allowanceCommand(part.id, feature.id, id, tools))
      }
    >
      {t('properties.addAllowance')}
    </ReasonedButton>
  );
}

function findSelected(
  project: Project,
  selected: ReadonlySet<string>,
): { part: Part; feature: Feature } | null {
  if (selected.size !== 1) return null;
  const [id] = [...selected];
  for (const part of project.parts) {
    const feature = part.features.find((f) => f.id === id);
    if (feature !== undefined) return { part, feature };
  }
  return null;
}

/**
 * What a feature is, for its heading: in the maker's words, the ones the
 * drawing modes already use — not the model's "cut line (outer)" beside a
 * feature named "Outline" (F.1). A cut contour is two things to a maker.
 */
function kindOf(feature: Feature): Exclude<Feature['kind'], 'cut-contour'> | 'outline' | 'cut-out' {
  if (feature.kind !== 'cut-contour') return feature.kind;
  return feature.role === 'outer' ? 'outline' : 'cut-out';
}

/**
 * Which feature a derived feature follows, and what it could follow instead.
 *
 * Re-pointing is how a relationship survives replacing its source (ADR 0009).
 * Only sources the graph would accept are offered — the same `followRefusal`
 * the command enforces — so the list never promises what the command refuses.
 */
function FollowsField({
  store,
  project,
  feature,
}: {
  store: DocumentStore;
  project: Project;
  feature: Feature;
}) {
  const { t } = useI18n();
  if (feature.source.kind !== 'derived') return null;
  const current = feature.source.sourceId;

  const options = project.parts.flatMap((part) =>
    part.features
      .filter(
        (candidate) =>
          candidate.id === current ||
          (candidate.id !== feature.id &&
            followRefusal(project, feature.id, candidate.id) === null),
      )
      .map((candidate) => ({ id: candidate.id, label: `${part.name} › ${candidate.name}` })),
  );

  // Named for the relationship it actually is, one word each (F.1): a stitch
  // line Follows its outline; a counterpart Mirrors its original.
  const mirrored = isMirrored(feature);

  return (
    <div className="field">
      <span className="field-label">
        {mirrored ? t('properties.mirrors') : t('properties.follows')}
      </span>
      <Select
        testId="follows"
        label={mirrored ? t('properties.mirrors') : t('properties.follows')}
        value={current}
        options={options.map((option) => ({ value: option.id, label: option.label }))}
        onChange={(source) => store.dispatch(setSource(feature.id, source))}
      />
    </div>
  );
}

/**
 * What there is to measure on this feature, and nothing that means nothing.
 *
 * A perimeter and an area are facts about a closed shape. A line has a length
 * and no area; a stitch line's length is its thread run; a hole's size is its
 * diameter, already in its editor; a hole set's numbers are its count and
 * spacing; and a label's path is only the box its words occupy (F.1, audit
 * §3.6). A dimension's value is read from the same laid-out label the canvas
 * draws and the PDF prints, so the three cannot disagree.
 */
function Measured({
  project,
  feature,
  resolved,
}: {
  project: Project;
  feature: Feature;
  resolved: Extract<ResolvedFeature, { ok: true }>;
}) {
  const { t, length: written, units } = useI18n();
  if (
    feature.kind === 'text-label' ||
    feature.kind === 'hardware-hole' ||
    isHolesAlongALine(feature.kind)
  ) {
    return null;
  }

  if (feature.kind === 'measurement') {
    const source = feature.source;
    const names = [
      ...new Set(
        source.kind === 'measurement'
          ? [source.a.featureId, source.b.featureId].map((id) => sourceNameOf(project, id, t))
          : [],
      ),
    ];
    return (
      <section className="panel-section">
        <div className="readout key">
          <span>{t('properties.reads')}</span>
          <b data-testid="dimension-value">
            {resolved.text === undefined
              ? '—'
              : `${dimensionNumber(resolved.text.layout.text, resolved.path, source, units.length)} ${units.length}`}
          </b>
        </div>
        <div className="readout">
          <span>{t('properties.measures')}</span>
          <b className="readout-words">{names.join(' · ')}</b>
        </div>
      </section>
    );
  }

  const length = (
    <b data-testid="measured-length">{written(reading(PathOps.length(resolved.path)))}</b>
  );
  // A skive band's path is its inner edge: what it encloses is not the band.
  if (!resolved.path.closed || feature.kind === 'stitch-line' || resolved.edge !== undefined) {
    return (
      <section className="panel-section">
        <div className="panel-heading">{t('properties.measured')}</div>
        <div className="readout">
          <span>{t('properties.length')}</span>
          {length}
        </div>
      </section>
    );
  }

  return (
    <section className="panel-section">
      <div className="panel-heading">{t('properties.measured')}</div>
      <div className="readout">
        <span>{t('properties.perimeter')}</span>
        {length}
      </div>
      <div className="readout">
        <span>{t('properties.area')}</span>
        <b>{pieceArea(PathOps.area(resolved.path), units.length)}</b>
      </div>
    </section>
  );
}

/**
 * What the app makes after a new outline (U.18, R-16): the stitch margin and
 * the iron from Settings › My tools, shown while a piece is being drawn. They
 * are My tools' own values, not a copy — *Stitch + allowance* and the selection
 * bar's next steps read the same preferences, so a change here is a change
 * there, and Settings shows it.
 */
function AfterTheOutline({
  tools,
  onTools,
}: {
  tools: MakerTools;
  onTools: (changes: Partial<MakerTools>) => void;
}) {
  const { t } = useI18n();
  return (
    <section className="panel-group" data-testid="drawing-defaults">
      <div className="panel-heading">
        {t('properties.afterOutline.title')}
        <HelpTip text={t('properties.afterOutline.note', { tools: t('settings.section.tools') })} />
      </div>
      <NumberField
        label={t('properties.afterOutline.stitchLine')}
        value={tools.stitchMarginMm}
        min={MARGIN_MIN_MM}
        step={MARGIN_STEP_MM}
        onCommit={(stitchMarginMm) => onTools({ stitchMarginMm })}
      />
      {tools.irons.length === 0 ? (
        <p className="panel-note">{t('settings.tools.noIrons')}</p>
      ) : (
        <div className="field">
          <span className="field-label">{t('properties.afterOutline.holes')}</span>
          <span className="field-input">
            <Select
              testId="drawing-iron"
              label={t('properties.afterOutline.holes')}
              value={tools.defaultIronId ?? ''}
              options={tools.irons.map((iron) => ({ value: iron.id, label: iron.name }))}
              onChange={(defaultIronId) => onTools({ defaultIronId })}
            />
          </span>
        </div>
      )}
    </section>
  );
}
