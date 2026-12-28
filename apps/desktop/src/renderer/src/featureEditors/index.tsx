import {
  convertToPath,
  convertToPathRefusal,
  setCountedElsewhere,
  setDerivation,
  setFastener,
  setFoldDirection,
  setFoldHardware,
  setFoldNesting,
  setHardwareType,
  setLabelSize,
  setLabelText,
  setMarkingPurpose,
  setMeasurement,
  setShape,
  takeHardware,
} from '@leathercad/document';
import { QUANTUM_MM, approxZero } from '@leathercad/core';
import type { DocumentStore } from '@leathercad/document';
import {
  findFeature,
  foldRings,
  hardwareOriginals,
  isOpened,
  isPunched,
  type Derivation,
  type Feature,
  type FoldLine,
  type ParametricShape,
  type Project,
} from '@leathercad/domain';
import type { HardwareItem, Iron } from '@leathercad/platform';
import type { JSX, ReactNode } from 'react';

import { reading } from '../../../shared/lengths.js';
import { diameterRefusal } from '../fastener.js';
import { openedBy } from '../foldAllowance.js';
import { fittedBy } from '../gusset.js';
import { offsetRunAnchors, openSides, offsetRunRefusal } from '../offsetRun.js';
import { lockedRefusal } from '../outlineSizes.js';
import { useI18n } from '../i18n.js';
import { ToolIcon } from '../icons/ToolIcon.js';
import { useKeysInSentences } from '../keyCaps.js';
import { choiceOf, hardwareOf, isSized, withKept } from '../myHardware.js';
import { Tile } from '../Tiles.js';
import { ShapeEditor } from '../shapeEditors/index.js';
import { HelpTip } from '../Tooltip.js';
import { DiameterField } from './DiameterField.js';
import { FastenerFields, HardwareReading } from './FastenerFields.js';
import { FromMyHardware } from './FromMyHardware.js';
import { FoldHardwareFields, FoldHardwareReading, LeatherThere } from './FoldHardwareFields.js';
import { FoldLineEditor } from './FoldLineEditor.js';
import { FoldNestingEditor } from './FoldNestingEditor.js';
import { CountedElsewhereField, HardwareHoleEditor } from './HardwareHoleEditor.js';
import { HoleRowEditor } from './HoleRowEditor.js';
import { SkiveBandEditor } from './SkiveBandEditor.js';
import { MarkingLineEditor } from './MarkingLineEditor.js';
import { MeasurementEditor } from './MeasurementEditor.js';
import { StitchHoleSetEditor } from './StitchHoleSetEditor.js';
import { StitchLineEditor } from './StitchLineEditor.js';
import { TextLabelEditor } from './TextLabelEditor.js';

/** The maker's hardware as Properties reads and adds to it. */
interface MyHardwareList {
  readonly items: readonly HardwareItem[];
  readonly onItems: (items: readonly HardwareItem[]) => void;
  readonly nextId: () => string;
}

/**
 * The parameters of whatever is selected.
 *
 * Two questions, asked in order. **What is it** — a fold has a direction, a
 * marking line a purpose, a hole a piece of hardware it is for; these belong to
 * the feature whatever its geometry happens to be. Then **where does its
 * geometry come from** — a shape has dimensions, a derived feature has the
 * relationship that produced it and no coordinates of its own.
 *
 * Keeping them separate is what lets a fold line drawn freehand still have an
 * editable direction, and a hardware hole get its diameter from
 * `CircleEditor` without restating it.
 */
export function FeatureEditor({
  store,
  feature,
  lineIsOpen = false,
  irons,
  hardware: mine,
  length = null,
}: {
  store: DocumentStore;
  feature: Feature;
  /** Whether the line a hole set follows has ends (Q47). */
  lineIsOpen?: boolean;
  /** The maker's irons (U.13), for a hole set's Iron menu. */
  irons: readonly Iron[];
  /** The maker's snaps, rivets and screws (9.3b): what a hole can be made for, and kept in. */
  hardware: MyHardwareList;
  /** What a line set in from an edge came out as, read beside its margin, or how long a fold is. */
  length?: ReactNode;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const source = feature.source;
  const own = ownParameters(store, feature, length);
  // Said of a hole drawn or placed from an edge, and of one kept when what it
  // mirrored was deleted; a counterpart reads its original's.
  const listed = isPunched(feature) && !isMirrored(feature) && (
    <FromMyHardware
      hole={feature}
      items={mine.items}
      onChoose={(item) => {
        if (isSized(item)) store.dispatch(takeHardware(feature.id, choiceOf(item)));
      }}
    />
  );
  const keep =
    isPunched(feature) && hardwareOf(mine.items, feature) === undefined
      ? () => {
          const kept = withKept(mine.items, feature, mine.nextId());
          if (kept !== null) mine.onItems(kept);
        }
      : null;
  const hardware = feature.kind === 'hardware-hole' && !isMirrored(feature) && (
    <>
      {listed}
      <FastenerFields
        onKeep={keep}
        key={`fastener-${feature.id}`}
        hole={feature}
        onChange={(fastener) => store.dispatch(setFastener(feature.id, fastener))}
      >
        <CountedElsewhereField
          hole={feature}
          onChange={(elsewhere) => store.dispatch(setCountedElsewhere(feature.id, elsewhere))}
        />
      </FastenerFields>
    </>
  );

  // A label's parameters *are* its source: the words, where they sit and how
  // big they print.
  if (feature.kind === 'text-label') {
    return (
      <TextLabelEditor
        feature={feature}
        onText={(text) => store.dispatch(setLabelText(feature.id, text))}
        onSize={(sizeMm) => store.dispatch(setLabelSize(feature.id, sizeMm))}
      />
    );
  }

  // A dimension's parameters are how it is drawn, not what it says.
  if (feature.kind === 'measurement') {
    return (
      <MeasurementEditor
        source={feature.source}
        onChange={(change) => store.dispatch(setMeasurement(feature.id, change))}
      />
    );
  }

  if (source.kind === 'shape') {
    return (
      <>
        {own}
        {/* Each its own: whether its corners are set one by one is asked anew of the next. */}
        <ShapeEditor
          key={feature.id}
          shape={source.shape}
          punched={feature.kind === 'hardware-hole'}
          refuseSize={(side, size) =>
            source.shape.type === 'rect'
              ? lockedRefusal(
                  store.getState().document.project,
                  feature.id,
                  source.shape,
                  side,
                  size,
                  t,
                )
              : null
          }
          refuseDiameter={(diameterMm) =>
            feature.kind === 'hardware-hole'
              ? diameterRefusal(diameterMm, feature.fastener, { t, enter: keys['enter'] ?? '' })
              : null
          }
          onChange={(shape) => store.dispatch(setShape(feature.id, shape))}
        />
        {hardware}
        <OpenedNote project={store.getState().document.project} feature={feature} />
      </>
    );
  }

  if (source.kind === 'derived') {
    const change = (op: Derivation): void => {
      store.dispatch(setDerivation(feature.id, op));
    };

    switch (source.op.type) {
      case 'offset':
        return (
          <StitchLineEditor
            key={feature.id}
            op={source.op}
            length={length}
            onChange={change}
            canChooseRun={feature.kind === 'stitch-line'}
            anchors={offsetRunAnchors(store.getState().document.project, feature)}
            sides={openSides(store.getState().document.project, feature)}
            cornersOf={source.sourceId}
            refusal={(op) => offsetRunRefusal(store.getState().document.project, feature, op)}
          />
        );
      case 'stitch-holes':
        return (
          <StitchHoleSetEditor op={source.op} irons={irons} open={lineIsOpen} onChange={change} />
        );
      case 'hole-row':
        return feature.kind === 'hole-row' ? (
          <HoleRowEditor
            feature={feature}
            op={source.op}
            onChange={change}
            onFastener={(fastener) => store.dispatch(setFastener(feature.id, fastener))}
            onKeep={keep}
            listed={listed}
          />
        ) : null;
      case 'from-edge': {
        // As any hole is said: what it is for and how big. Its distances are
        // where it is, so *Position* asks for them (9.24b).
        const { op } = source;
        return feature.kind === 'hardware-hole' ? (
          <>
            {own}
            <DiameterField
              radiusMm={op.radiusMm}
              fastener={feature.fastener}
              onRadius={(radiusMm) => change({ ...op, radiusMm })}
            />
            {hardware}
          </>
        ) : null;
      }
      case 'skive-band':
        return <SkiveBandEditor op={source.op} onChange={change} />;
      case 'mirror':
        // Nothing, deliberately. A counterpart's parameters are an axis and a
        // glide, and neither is a number anyone should have to reason about:
        // *where it is* is said by dragging it, and *what it is* is said by
        // the note above. Falling through to the freehand message below would
        // be worse than silence — a counterpart is not freehand geometry, and
        // vertex editing would not help it. A hole's hardware is said (9.3a),
        // since the board draws it.
        return own;
    }
  }

  if (own !== null) {
    return (
      <>
        {own}
        {hardware}
      </>
    );
  }

  return (
    // Said in the maker's words, with the key the rail shows (3.9c): the
    // points are the parameters of a drawn path.
    <div className="readout">
      <span>
        {t('editor.tooth.holes')} <HelpTip text={t('editor.drawnByHand', keys)} />
      </span>
      <b className="readout-words">{t('editor.drawnByHandLabel')}</b>
    </div>
  );
}

/** Under sizes the board does not show: an outline its fold's allowance makes longer (9.1b). */
function OpenedNote({ project, feature }: { project: Project; feature: Feature }) {
  const { t } = useI18n();
  const fit = fittedBy(project, feature.id);
  if (fit !== null) return <FittedNote {...fit} />;
  if (!isOpened(feature)) return null;
  const fold = findFeature(project, feature.foldAllowance.foldId)?.feature.name ?? '';
  const allowanceMm = openedBy(project, feature.id);
  return (
    <p className="panel-note" data-testid="sizes-as-drawn">
      {allowanceMm === null
        ? t('fold.asDrawnFailed', { fold })
        : t('fold.asDrawn', { fold, allowance: reading(allowanceMm) })}
    </p>
  );
}

/** The same under a gusset fitted to its seam (9.1c). */
function FittedNote({ panel, changeMm }: NonNullable<ReturnType<typeof fittedBy>>) {
  const { t } = useI18n();
  if (changeMm !== null && approxZero(changeMm, QUANTUM_MM)) return null;
  return (
    <p className="panel-note" data-testid="sizes-as-drawn">
      {changeMm === null
        ? t('gusset.asDrawnFailed', { panel })
        : t(changeMm > 0 ? 'gusset.asDrawnLonger' : 'gusset.asDrawnShorter', {
            panel,
            change: reading(Math.abs(changeMm)),
          })}
    </p>
  );
}

/**
 * The way out of a shape's parameters (3.12): points in place of sizes. What it
 * gives and takes is its tooltip, and one step of undo brings the shape back.
 */
export function ConvertToPath({
  store,
  feature,
  shape,
}: {
  store: DocumentStore;
  feature: Feature;
  shape: ParametricShape;
}) {
  const { t } = useI18n();
  return (
    <Tile
      testId="convert-to-path"
      icon={<ToolIcon toolId="points" size={18} />}
      reason={convertToPathRefusal(store.getState().document.project, feature.id)}
      hint={t(`properties.convertToPathNote.${shape.type}`)}
      onClick={() => store.dispatch(convertToPath(feature.id))}
    >
      {t('properties.convertToPath')}
    </Tile>
  );
}

/** The ring or buckle a fold goes round (9.39); a mirrored fold's is its original's. */
function RingOf({ store, fold }: { store: DocumentStore; fold: FoldLine }) {
  const { project } = store.getState().document;
  const holds = foldRings(project)(fold);
  const leather = <LeatherThere project={project} foldId={fold.id} />;
  if (isMirrored(fold)) {
    return holds === undefined ? null : <FoldHardwareReading holds={holds} leather={leather} />;
  }
  return (
    <FoldHardwareFields
      key={fold.id}
      holds={holds}
      leather={leather}
      onChange={(next) => store.dispatch(setFoldHardware(fold.id, next))}
    />
  );
}

const isMirrored = ({ source }: Feature): boolean =>
  source.kind === 'derived' && source.op.type === 'mirror';

/** The fields belonging to the feature itself, or null if it has none. */
function ownParameters(
  store: DocumentStore,
  feature: Feature,
  length: ReactNode,
): JSX.Element | null {
  if (isPunched(feature) && isMirrored(feature)) {
    const originalOf = hardwareOriginals(store.getState().document.project);
    return <HardwareReading original={originalOf(feature)} />;
  }
  switch (feature.kind) {
    case 'fold-line':
      return (
        <>
          <FoldLineEditor
            feature={feature}
            onDirection={(direction) => store.dispatch(setFoldDirection(feature.id, direction))}
          />
          <FoldNestingEditor
            project={store.getState().document.project}
            feature={feature}
            onNesting={(nesting) => store.dispatch(setFoldNesting(feature.id, nesting))}
            dispatch={(command) => store.dispatch(command)}
          />
          {length}
          <RingOf store={store} fold={feature} />
        </>
      );
    case 'marking-line':
      return (
        <MarkingLineEditor
          feature={feature}
          onChange={(next) => store.dispatch(setMarkingPurpose(feature.id, next.purpose))}
        />
      );
    case 'hardware-hole':
      return (
        <HardwareHoleEditor
          feature={feature}
          onType={(type) => store.dispatch(setHardwareType(feature.id, type))}
        />
      );
    default:
      return null;
  }
}
