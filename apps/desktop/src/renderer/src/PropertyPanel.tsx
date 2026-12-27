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
  setFeatureLocked,
  setSource,
  setPartName,
  setPartGrain,
  setPartThickness,
  setPartMirroredPair,
  setPartQuantity,
  selectedFeatureIds,
} from '@leathercad/document';
import type { Diagnostic, Feature, Part, Problem, Project } from '@leathercad/domain';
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
import { HelpTip, Tooltip } from './Tooltip.js';
import { GuidesPanel } from './GuidesPanel.js';
import { ArrangePanel, PositionFields } from './ArrangePanel.js';
import { ProblemSection } from './ProblemSection.js';
import { ProductionSummary } from './ProductionSummary.js';
import { jobTotals, selectedCount } from './propertyFacts.js';
import { headerTrail, manySelectedText } from './selectionWords.js';
import { ActionSet, ReasonedButton, type ReasonedButtonProps } from './ReasonedButton.js';
import { resolvedFor } from './sheets.js';
import { ConvertToPath, FeatureEditor } from './featureEditors/index.js';
import { FLIP_ICON, MIRROR_ICON } from './icons/arrange.js';
import { Icon } from './icons/Icon.js';
import type { Mark } from './icons/markFor.js';
import { FeatureMark, MarkOf } from './icons/marks.js';
import { Select } from './Select.js';
import { TitleField } from './TitleField.js';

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
  sewing = false,
}: {
  seamPanel?: ReactNode;
  /** A seam is being sewn: its fields come first, before the feature's own. */
  sewing?: boolean;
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
    const { guide } = store.getState().selection;
    const many = selected.size > 1 || parts.length > 1;
    const nothing = selected.size === 0 && parts.length === 0;
    // The job is what Properties is about while nothing else is.
    const job = nothing && guide === undefined && sizing === null && project.parts.length > 0;
    return (
      <aside
        className="panel properties"
        tabIndex={-1}
        data-testid="property-panel"
        aria-label={t('properties.title')}
      >
        {job ? (
          <JobHeader project={project} toggle={toggle} />
        ) : (
          <header className="panel-header" data-testid="property-header">
            <h2 className="header-name">
              {guide !== undefined
                ? t('guides.selected')
                : many
                  ? manySelectedText(selectedCount(project, selected, selectedParts), t)
                  : sizing !== null
                    ? t('properties.drawing')
                    : t('properties.title')}
            </h2>
            {toggle}
          </header>
        )}
        {seamPanel}
        {nothing && guide === undefined && sizing === null && !job && (
          <p className="panel-empty">{t('properties.nothingSelected', keys)}</p>
        )}
        {many && (
          <ArrangePanel
            store={store}
            project={project}
            ids={selectedFeatureIds(project, store.getState().selection)}
          />
        )}
        {sizing !== null && selected.size === 0 && (
          <section className="panel-group" data-testid="drawing-sizes">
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
        {drawingPiece && nothing && <AfterTheOutline tools={tools} onTools={onTools} />}
        {job && <ProductionSummary project={project} />}
        {nothing && (guidesMode || (project.guides?.length ?? 0) > 0) && (
          <GuidesPanel store={store} project={project} nextId={nextId} />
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
    R-05's order, the order of the work: what it is made of, what that came
    out as and what it follows; the piece it is, for an outline; what to make
    from it next; arranging it; and deleting it last, alone at the foot. What
    is typed stands in a well, what is read stands on the panel, and what is
    pressed is raised from it, so the three are told apart without reading.
  */
  return (
    <aside
      className="panel properties"
      tabIndex={-1}
      data-testid="property-panel"
      aria-label={t('properties.title')}
    >
      {/*
        What is selected stays in view however far the fields scroll: its mark
        — the one the parts tree uses (F.6) — and its name, which is typed
        here; and under it, where it is and whether it is held.
      */}
      <header className="panel-header" data-testid="property-header">
        <MarkOf feature={feature} />
        <h2 className="visually-hidden">{isOutline ? part.name : feature.name}</h2>
        {isOutline ? (
          <PieceTitle store={store} part={part} label={t('properties.piece')} />
        ) : (
          <TitleField
            testId="feature-name"
            label={t('properties.name')}
            value={feature.name}
            disabled={feature.locked}
            onName={(name) => store.dispatch(renameFeature(feature.id, name))}
          />
        )}
        {toggle}
        <div className="header-trail">
          <p data-testid="property-trail">{headerTrail(project, part, feature, t).join(' › ')}</p>
          {isMirrored(feature) && (
            // So a selected counterpart never reads as an ordinary independent
            // feature. What it *is* belongs beside its name, not three fields
            // down.
            <span className="badge" data-testid="mirrored-badge">
              {t('properties.mirrors')}
            </span>
          )}
          {feature.locked && (
            // The way out beside the state, rather than a sentence about where it is.
            <span className="locked-state">
              <Icon of="locked" size={12} />
              <span data-testid="locked-badge">{t('properties.locked')}</span>
              <button
                type="button"
                className="link-button"
                data-testid="unlock-feature"
                onClick={() => store.dispatch(setFeatureLocked([feature.id], false))}
              >
                {t('actions.unlock')}
              </button>
            </span>
          )}
        </div>
      </header>

      {sewing && seamPanel}
      <div className="panel-group">
        {/*
          A `fieldset` rather than a `disabled` on each control: every field in
          here, and every field a later editor adds, is disabled by the fact of
          the lock rather than by remembering to ask. Without it the panel
          offers a width box on a locked outline, the user types 120, presses
          Enter, and nothing happens with nothing said (S7, X1). Disabled, a
          field loses its well and is only read.
        */}
        <fieldset className="field-group" disabled={feature.locked}>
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

        {feature.source.kind === 'derived' && (
          <fieldset className="field-group" disabled={feature.locked}>
            <FollowsField store={store} project={project} feature={feature} />
          </fieldset>
        )}
        {feature.kind !== 'text-label' && feature.source.kind === 'shape' && (
          <ConvertToPath store={store} feature={feature} shape={feature.source.shape} />
        )}
        {feature.frozenFrom !== undefined && (
          <p className="panel-note" data-testid="frozen-note">
            {t('properties.frozenNote', { source: feature.frozenFrom })}
          </p>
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

      {!sewing && seamPanel}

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

      {isOutline && <PartFields store={store} part={part} headed />}

      <AddActions
        store={store}
        project={project}
        part={part}
        feature={feature}
        nextId={nextId}
        tools={tools}
      />

      <section className="panel-group" data-testid="arrange">
        <h3 className="panel-heading">{t('properties.arrange')}</h3>
        <PositionFields
          store={store}
          project={project}
          ids={[feature.id]}
          reasonSaid={feature.locked}
        />
        {/*
          Flipping the piece itself, about its own centre — it stays where it
          is and faces the other way, and nothing is linked afterwards. Asked
          before the gesture is offered, from the same query the command
          checks, so a button that would do nothing says why instead (X1).
        */}
        <ActionSet label={t('properties.flipLabel')}>
          <FlipButton store={store} project={project} ids={[feature.id]} axis="horizontal" />
          <FlipButton store={store} project={project} ids={[feature.id]} axis="vertical" />
        </ActionSet>
        {/*
          Mirror is the other thing entirely: flip changes this piece, mirror
          makes a counterpart that stays matched to it (ADR 0012). Side by side
          because that is where the maker looks for both, and named differently
          because they are not variants of each other; each button's tooltip
          says what it makes.
        */}
        <ActionSet label={t('properties.mirrorLabel')}>
          <MirrorButton
            store={store}
            project={project}
            feature={feature}
            axis="horizontal"
            nextId={nextId}
          />
          <MirrorButton
            store={store}
            project={project}
            feature={feature}
            axis="vertical"
            nextId={nextId}
          />
          <FoldMirrorButton
            store={store}
            project={project}
            part={part}
            feature={feature}
            nextId={nextId}
          />
        </ActionSet>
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
 * the sheets to print, "2 sheets · A4, portrait". What to cut and punch is the
 * Summary's, under it.
 */
function JobHeader({ project, toggle }: { project: Project; toggle: ReactNode }) {
  const { t } = useI18n();
  const job = jobTotals(project);
  const paper = {
    paper: job.paper,
    orientation: t(`sheets.orientation.${job.orientation}`),
  };
  return (
    <header className="panel-header" data-testid="job-totals">
      <h2 className="header-name">
        {project.name.trim() === '' ? t('app.untitled') : project.name}
      </h2>
      {toggle}
      <div className="header-trail">
        <p data-testid="job-sheets">
          {t('sheetsView.sheetCount', { count: job.sheets })}
          {' · '}
          {t(job.scaleCheckOnly ? 'properties.job.scaleCheckOnly' : 'properties.job.paper', paper)}
        </p>
      </div>
    </header>
  );
}

/** A piece's name, typed as the panel's title: its own panel's, and its outline's. */
function PieceTitle({ store, part, label }: { store: DocumentStore; part: Part; label: string }) {
  return (
    <TitleField
      testId="part-name"
      label={label}
      value={part.name}
      onName={(name) => store.dispatch(setPartName(part.id, name))}
    />
  );
}

/**
 * A piece's own fields: how many to cut, and its leather. Under an outline
 * (`headed`) they are the piece's and the fields above are the outline's, so a
 * heading says where one ends; the piece's own panel needs none.
 */
function PartFields({
  store,
  part,
  headed = false,
}: {
  store: DocumentStore;
  part: Part;
  headed?: boolean;
}) {
  const { t } = useI18n();
  const pairId = useId();
  return (
    <section className="panel-group" data-testid="part-fields">
      {headed && <h3 className="panel-heading">{t('properties.piece')}</h3>}
      <NumberField
        label={t('properties.cut')}
        value={part.quantity}
        suffix={t('properties.cutSuffix')}
        accessibleName={t('properties.cutName')}
        min={1}
        precision={0}
        onCommit={(value) => store.dispatch(setPartQuantity(part.id, value))}
      />
      {/* A div, not a label: the tooltip's bubble inside would join the box's name. */}
      <div className="field field-check">
        <span className="field-label">
          <label htmlFor={pairId}>{t('properties.mirroredPair')}</label>
        </span>
        <Tooltip text={t('properties.mirroredPairNote')}>
          <input
            id={pairId}
            type="checkbox"
            data-testid="part-mirrored-pair"
            checked={part.mirroredPair === true}
            onChange={(event) => store.dispatch(setPartMirroredPair(part.id, event.target.checked))}
          />
        </Tooltip>
      </div>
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
      {/* Which way the grain runs (9.22): an angle, or blank for not said. */}
      <NumberField
        label={t('properties.grain')}
        value={part.grainDeg ?? null}
        suffix="°"
        accessibleName={t('properties.grainName')}
        placeholder={t('editor.notSet')}
        precision={1}
        onCommit={(value) => store.dispatch(setPartGrain(part.id, value))}
        onClear={() => store.dispatch(setPartGrain(part.id, null))}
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

  // The feature panel's order (R-05): what it came out as, how it is cut,
  // arranging it, and deleting it last.
  return (
    <aside
      className="panel properties"
      tabIndex={-1}
      data-testid="property-panel"
      aria-label={t('properties.title')}
    >
      <header className="panel-header" data-testid="property-header">
        <FeatureMark mark="piece" />
        <h2 className="visually-hidden">{part.name}</h2>
        <PieceTitle store={store} part={part} label={t('properties.name')} />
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

      <PartFields store={store} part={part} />

      {ids.length > 0 && (
        <section className="panel-group" data-testid="arrange">
          <h3 className="panel-heading">{t('properties.arrange')}</h3>
          <PositionFields store={store} project={project} ids={ids} />
          <ActionSet label={t('properties.flipLabel')}>
            <FlipButton store={store} project={project} ids={ids} axis="horizontal" />
            <FlipButton store={store} project={project} ids={ids} axis="vertical" />
          </ActionSet>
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
function MirrorButton({
  store,
  project,
  feature,
  axis,
  nextId,
}: {
  store: DocumentStore;
  project: Project;
  feature: Feature;
  axis: MirrorDirection;
  nextId: () => string;
}) {
  const { t } = useI18n();
  // An outline is the piece itself: its counterpart is a second piece, so it
  // goes into a part of its own (a piece of leather has one edge).
  const wholePiece = feature.kind === 'cut-contour' && feature.role === 'outer';
  return (
    <ReasonedButton
      testId={`mirror-${axis}`}
      reason={mirrorRefusal(project, [feature.id], axis)}
      hint={t(`properties.mirrorHint.${wholePiece ? 'piece' : 'counterpart'}.${axis}`)}
      label={t(`properties.mirror.${axis}`)}
      onClick={() => {
        const placement = mirrorAxisFor(project, [feature.id], axis);
        if (placement === null) return;
        const id = nextId();
        store.dispatch(mirrorFeatures([feature.id], [id], placement, [nextId()]));
        store.select([id]);
      }}
    >
      <Icon of={MIRROR_ICON[axis]} />
    </ReasonedButton>
  );
}

/**
 * Folding a feature across a fold line — the symmetry that keeps working.
 *
 * Offered only when the part has **exactly one** fold line, and named after
 * it, because the fold is an explicit dependency and never a guess: a mirror
 * about the wrong crease is not visibly wrong until the leather is cut. With
 * several folds the maker has to say which, which is 4.8b's selection path
 * rather than this shortcut.
 */
function FoldMirrorButton({
  store,
  project,
  part,
  feature,
  nextId,
}: {
  store: DocumentStore;
  project: Project;
  part: Part;
  feature: Feature;
  nextId: () => string;
}) {
  const { t } = useI18n();
  const [fold, another] = part.features.filter((candidate) => candidate.kind === 'fold-line');
  if (fold === undefined || another !== undefined) return null;
  return (
    <ReasonedButton
      testId="mirror-across-fold"
      reason={foldMirrorRefusal(project, [feature.id], fold.id)}
      hint={t('properties.foldMirrorHint', { fold: fold.name })}
      label={t('properties.foldMirror')}
      onClick={() => {
        const id = nextId();
        store.dispatch(mirrorAcrossFold([feature.id], [id], fold.id));
        store.select([id]);
      }}
    >
      <FeatureMark mark="mirror-across-fold" tone="current" />
    </ReasonedButton>
  );
}

/**
 * Removing the piece or the feature, or saying why it cannot be removed —
 * alone in a footer under a rule, with its glyph and its key (R-05), and in
 * view however far the fields above it scroll. Quiet until it is pointed at,
 * when it turns red: it is the panel's last thing, not its loudest. Deleting is one step of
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
function FlipButton({
  store,
  project,
  ids,
  axis,
}: {
  store: DocumentStore;
  project: Project;
  ids: readonly string[];
  axis: FlipAxis;
}) {
  const { t } = useI18n();
  return (
    <ReasonedButton
      testId={`flip-${axis}`}
      reason={flipRefusal(project, ids, axis)}
      hint={t(`properties.flipHint.${axis}`)}
      label={t(`properties.flip.${axis}`)}
      onClick={() => store.dispatch(flipFeatures(ids, axis))}
    >
      <Icon of={FLIP_ICON[axis]} />
    </ReasonedButton>
  );
}

/**
 * What can be made from what is selected, each by the mark of the line it adds.
 *
 * Actions, not modes: each one fires once and finishes, so by the tool
 * palette's own rule they belong here in the selection scope rather than in
 * the mode rail. They appear only where they mean something — you cannot put
 * holes on an outline, only on the stitch line that follows it, and a row of
 * punched holes goes on a marking line drawn for it (4.14). Between what
 * the selection is and arranging it (R-05), in the order the work
 * goes: stitch line, holes, seam allowance (R-14).
 */
function AddActions({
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
  const headingId = useId();
  const actions: readonly AddAction[] =
    feature.kind === 'cut-contour'
      ? [
          {
            testId: 'add-stitch-line',
            mark: 'stitch-line',
            makes: t('featureKind.stitch-line'),
            hint: t('properties.addStitchLineHint'),
            // The maker's margin, from My tools (U.13): values come from the
            // maker's settings, never a constant here (D7, X8). The selection
            // bar's step runs the same (U.17).
            add: () =>
              derive(store, nextId, (id) => stitchLineCommand(part.id, feature.id, id, tools)),
          },
          {
            testId: 'add-skive-band',
            mark: 'marking',
            makes: t('properties.skiveBand'),
            hint: t('properties.addSkiveBandHint'),
            add: () => derive(store, nextId, (id) => addSkiveBand(part.id, id, feature.id)),
          },
          {
            testId: 'add-overall-size',
            mark: 'measurement',
            makes: t('properties.overallSize'),
            hint: t('properties.addOverallSizeHint'),
            // Two dimensions in one step (Q15), both selected, as one is after
            // the Measure tool.
            add: () => {
              const width = nextId();
              const height = nextId();
              store.dispatch(addOverallSize(feature.id, width, height));
              store.select([width, height]);
            },
          },
        ]
      : feature.kind === 'stitch-line'
        ? [
            {
              testId: 'add-stitch-holes',
              mark: 'stitch-holes',
              makes: t('featureKind.stitch-hole-set'),
              hint: t('properties.addHolesHint'),
              // Likewise the iron: the maker's default, its pitch and its name.
              add: () =>
                derive(store, nextId, (id) => holesCommand(part.id, feature.id, id, tools)),
            },
            {
              // Growing the cut edge outward from the stitching that defines
              // it: the other thing a maker does to a stitch line, and drawing
              // the stitching first and deciding on the edge after is the
              // common order. It builds the identical derivation *Stitch +
              // allowance* does.
              testId: 'add-allowance',
              mark: 'seam-allowance',
              makes: t('properties.seamAllowance'),
              hint: t('properties.addAllowanceHint'),
              reason: allowanceRefusal(project, feature.id),
              add: () =>
                derive(store, nextId, (id) => allowanceCommand(part.id, feature.id, id, tools)),
            },
          ]
        : // Not along a skive band (9.21): its line is where the thinning
          // stops, not a line to punch along.
          feature.kind === 'marking-line' &&
            !(feature.source.kind === 'derived' && feature.source.op.type === 'skive-band')
          ? [
              {
                testId: 'add-hole-row',
                mark: 'hardware-hole',
                makes: t('featureKind.hole-row'),
                hint: t('properties.addHoleRowHint'),
                add: () => derive(store, nextId, (id) => addHoleRow(part.id, id, feature.id)),
              },
            ]
          : [];
  if (actions.length === 0) return null;
  return (
    <div className="panel-group" data-testid="add-actions" role="group" aria-labelledby={headingId}>
      <h3 className="panel-heading" id={headingId}>
        {t('properties.add')}
      </h3>
      {actions.map(({ testId, mark, makes, hint, reason = null, add }) => (
        <ReasonedButton key={testId} testId={testId} hint={hint} reason={reason} onClick={add}>
          <FeatureMark mark={mark} />
          {makes}
        </ReasonedButton>
      ))}
    </div>
  );
}

/** One thing *Add* offers: what it makes, by its mark and name, and how. */
interface AddAction {
  readonly testId: string;
  readonly mark: Mark;
  /** The word on the button, which is its name: *Add* is the group's. */
  readonly makes: string;
  readonly hint: string;
  readonly reason?: Problem | null;
  readonly add: () => void;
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

  /*
    A maker who moves the original and watches the counterpart go the *other*
    way needs to be able to find out why: the mirror line is fixed, which is
    what makes the pair predictable. The axis and glide themselves are never
    shown: "where it is" is said by dragging it.
  */
  const { op } = feature.source;
  const source = sourceNameOf(project, current, t);
  const why =
    op.type !== 'mirror'
      ? null
      : op.axis.kind === 'fold'
        ? t('properties.mirrorFoldNote', { source, fold: sourceNameOf(project, op.axis.foldId, t) })
        : t('properties.mirrorLineNote', { source });

  // Named for the relationship it actually is, one word each (F.1): a stitch
  // line Follows its outline; a counterpart Mirrors its original.
  const mirrored = isMirrored(feature);

  const label = mirrored ? t('properties.mirrors') : t('properties.follows');

  return (
    <div className="field">
      <span className="field-label">
        {label}
        {why !== null && <HelpTip testId="mirror-note" text={why} />}
      </span>
      <Select
        testId="follows"
        label={label}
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
      <section className="panel-section" aria-label={t('properties.measured')}>
        <div className="readout">
          <span>{t('properties.length')}</span>
          {length}
        </div>
      </section>
    );
  }

  return (
    <section className="panel-section" aria-label={t('properties.measured')}>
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
      <h3 className="panel-heading">
        {t('properties.afterOutline.title')}
        <HelpTip text={t('properties.afterOutline.note', { tools: t('settings.section.tools') })} />
      </h3>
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
