import {
  convertToPath,
  convertToPathRefusal,
  setDerivation,
  setFastener,
  setFoldDirection,
  setFoldNesting,
  setHardwareType,
  setLabelSize,
  setLabelText,
  setMarkingPurpose,
  setMeasurement,
  setShape,
} from '@leathercad/document';
import { QUANTUM_MM, approxZero } from '@leathercad/core';
import type { DocumentStore } from '@leathercad/document';
import {
  findFeature,
  hardwareOriginals,
  isOpened,
  isPunched,
  type Derivation,
  type Feature,
  type ParametricShape,
  type Project,
  type Severity,
  type StitchHoles,
} from '@leathercad/domain';
import type { Iron } from '@leathercad/platform';
import type { JSX } from 'react';

import { reading } from '../../../shared/lengths.js';
import { diameterRefusal } from '../fastener.js';
import { openedBy } from '../foldAllowance.js';
import { fittedBy } from '../gusset.js';
import { offsetRunAnchors, openSides, offsetRunRefusal } from '../offsetRun.js';
import { lockedRefusal } from '../outlineSizes.js';
import { useI18n } from '../i18n.js';
import { useKeysInSentences } from '../keyCaps.js';
import { ReasonedButton } from '../ReasonedButton.js';
import { ShapeEditor } from '../shapeEditors/index.js';
import { HelpTip } from '../Tooltip.js';
import { HardwareReading } from './FastenerFields.js';
import { FoldLineEditor } from './FoldLineEditor.js';
import { FoldNestingEditor } from './FoldNestingEditor.js';
import { HardwareHoleEditor } from './HardwareHoleEditor.js';
import { HoleRowEditor } from './HoleRowEditor.js';
import { SkiveBandEditor } from './SkiveBandEditor.js';
import { MarkingLineEditor } from './MarkingLineEditor.js';
import { MeasurementEditor } from './MeasurementEditor.js';
import { StitchHoleSetEditor } from './StitchHoleSetEditor.js';
import { StitchLineEditor } from './StitchLineEditor.js';
import { TextLabelEditor } from './TextLabelEditor.js';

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
  holes,
  lineIsOpen = false,
  spacingReported,
  irons,
}: {
  store: DocumentStore;
  feature: Feature;
  holes: StitchHoles | undefined;
  /** Whether the line a hole set follows has ends (Q47). */
  lineIsOpen?: boolean;
  /** The maker's irons (U.13), for a hole set's Iron menu. */
  irons: readonly Iron[];
  /** How Problems rates a hole set's spacing, when it reports it at all. */
  spacingReported?: Severity | undefined;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const source = feature.source;
  const own = ownParameters(store, feature);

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
        <ShapeEditor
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
        <OpenedNote project={store.getState().document.project} feature={feature} />
        <ConvertToPath store={store} feature={feature} shape={source.shape} />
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
          <StitchHoleSetEditor
            op={source.op}
            holes={holes}
            reported={spacingReported}
            irons={irons}
            open={lineIsOpen}
            onChange={change}
          />
        );
      case 'hole-row':
        return feature.kind === 'hole-row' ? (
          <HoleRowEditor
            feature={feature}
            op={source.op}
            holes={holes}
            onChange={change}
            onFastener={(fastener) => store.dispatch(setFastener(feature.id, fastener))}
          />
        ) : null;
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

  if (own !== null) return own;

  return (
    // Said in the maker's words, with the key the rail shows (3.9c): the
    // points are the parameters of a drawn path.
    <p className="panel-empty">
      {t('editor.drawnByHandLabel')} <HelpTip text={t('editor.drawnByHand', keys)} />
    </p>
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
 * The way out of a shape's parameters (3.12), offered under them because it
 * is what the maker gives up: said plainly beside the button, not in a
 * tooltip, since after it the radius or the width can no longer be typed.
 * One step of undo brings the shape back.
 */
function ConvertToPath({
  store,
  feature,
  shape,
}: {
  store: DocumentStore;
  feature: Feature;
  shape: ParametricShape;
}) {
  const { t } = useI18n();
  const reason = convertToPathRefusal(store.getState().document.project, feature.id);
  return (
    <div className="panel-section" data-testid="convert-to-path-section">
      <ReasonedButton
        testId="convert-to-path"
        reason={reason}
        onClick={() => store.dispatch(convertToPath(feature.id))}
      >
        {t('properties.convertToPath')}
      </ReasonedButton>
      {reason === null && (
        <p className="panel-note" data-testid="convert-to-path-note">
          {t(`properties.convertToPathNote.${shape.type}`)}
        </p>
      )}
    </div>
  );
}

/** The fields belonging to the feature itself, or null if it has none. */
function ownParameters(store: DocumentStore, feature: Feature): JSX.Element | null {
  if (
    isPunched(feature) &&
    feature.source.kind === 'derived' &&
    feature.source.op.type === 'mirror'
  ) {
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
          onFastener={(fastener) => store.dispatch(setFastener(feature.id, fastener))}
        />
      );
    default:
      return null;
  }
}
