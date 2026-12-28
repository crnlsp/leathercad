import {
  distancesFrom,
  edgesToKeepFrom,
  isFromEdge,
  placeFreelyRefusal,
  placeFromEdgeRefusal,
  placeHardwareFreely,
  placeHardwareFromEdge,
  setDerivation,
  wayAlong,
  type DocumentStore,
  type HoleFromEdge,
} from '@leathercad/document';
import {
  findFeature,
  type AlongFrom,
  type FromEdge,
  type HardwareHole,
  type Project,
  type StraightEdge,
} from '@leathercad/domain';
import { useEffect, useId, useMemo, useState } from 'react';

import { useCornerFocus } from './cornerFocus.js';
import { edgeFocus } from './edgeFocus.js';
import { edgeName, edgeSides } from './edgeNames.js';
import { useI18n } from './i18n.js';
import { NumberField } from './NumberField.js';
import { ReasonedButton } from './ReasonedButton.js';
import { Select } from './Select.js';
import { HelpTip } from './Tooltip.js';
import { useSettled } from './useSettled.js';

const WAYS: readonly AlongFrom[] = ['middle', 'before', 'after'];

/** A hole's two distances: in from its edge, and along it. */
type Measure = 'in' | 'along';

/** The choice shown for a hole whose edge is gone, or is not straight: that one is to be made. */
const NONE = 'none';

/**
 * Where a hole kept from an edge is (9.24b): which edge, how far in from it,
 * and how far along it, from its middle or in from the edge at one end.
 *
 * **Choosing what it is measured from never moves the hole**: its distances are
 * what they are from there. The edge a field measures from is lit on the board
 * while the field has focus, and so is each one pointed at in a list, so an
 * edge is chosen by sight. Those that are no one side of the piece are named by
 * their corners, which the board then numbers.
 *
 * What is lit is worked out as it is drawn, from the field that has focus: Undo
 * changes the edge under it, and no field is told.
 */
export function EdgeFields({
  store,
  project,
  hole,
}: {
  store: DocumentStore;
  project: Project;
  hole: HoleFromEdge;
}) {
  const { t } = useI18n();
  const edgeId = useId();
  const { op, sourceId } = hole.source;
  const { corners, edges } = edgesToKeepFrom(project, hole);
  const contour = findFeature(project, sourceId)?.feature;
  const sides = edgeSides(edges, contour?.kind === 'cut-contour' ? contour.role : 'outer');
  const name = (edge: number): string => edgeName(edge, corners, sides, t);
  const here = edges.find(({ edge }) => edge === op.edge);
  const way = wayAlong(op);

  /** The edge a distance along this one starts at, or this one from its middle. */
  const edgeFrom = (each: AlongFrom): number =>
    (each === 'middle' ? null : here?.beside[each]?.edge) ?? op.edge;
  const [focused, setFocused] = useState<Measure | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const edgeOf: Readonly<Record<Measure, number>> = { in: op.edge, along: edgeFrom(way) };
  useEdgeLight(sourceId, pointed ?? (focused === null ? null : edgeOf[focused]));
  const lights = (measure: Measure) => ({
    onFocus: () => setFocused(measure),
    onBlur: () => setFocused(null),
  });
  const cornerFocus = useCornerFocus(sourceId);
  const ends = here === undefined ? [] : [edgeFrom('before'), edgeFrom('after')];
  const named = [...edges.map(({ edge }) => edge), ...ends];
  const numbers = named.every((edge) => sides.has(edge)) ? {} : cornerFocus;

  const change = (next: FromEdge | null): void => {
    if (next !== null) store.dispatch(setDerivation(hole.id, next));
  };

  return (
    <div className="field-group" {...numbers}>
      {/* A div, not a label: the (?) inside would join the select's name. */}
      <div className="field" {...lights('in')}>
        <span className="field-label">
          <label htmlFor={edgeId}>{t('edge.label')}</label>
          {here !== undefined && way === 'middle' && (
            <HelpTip text={t(isUpright(here) ? 'edge.upwards' : 'edge.toTheRight')} />
          )}
        </span>
        <Select
          id={edgeId}
          testId="edge"
          label={t('edge.label')}
          value={here === undefined ? NONE : String(op.edge)}
          options={[
            ...(here === undefined
              ? [{ value: NONE, label: t('edge.choose'), disabled: true }]
              : []),
            ...edges.map(({ edge }) => ({ value: String(edge), label: name(edge) })),
          ]}
          onPoint={(edge) => setPointed(edge === null || edge === NONE ? null : Number(edge))}
          onChange={(edge) => change(distancesFrom(project, hole, Number(edge), [way, ...WAYS]))}
        />
      </div>
      {here !== undefined && (
        <>
          <div className="field-group" {...lights('in')}>
            <NumberField
              label={t('edge.fromEdge')}
              value={op.insetMm}
              onCommit={(insetMm) => change({ ...op, insetMm })}
            />
          </div>
          <MeasuredFrom
            here={here}
            way={way}
            ways={WAYS.filter((each) => distancesFrom(project, hole, op.edge, [each]) !== null)}
            corners={corners}
            name={name}
            focus={lights('along')}
            onPoint={(each) => setPointed(each === null ? null : edgeFrom(each))}
            onChange={(each) => change(distancesFrom(project, hole, op.edge, [each]))}
          />
          <div className="field-group" {...lights('along')}>
            <DistanceAlong
              here={here}
              along={op.along}
              onChange={(along) => change({ ...op, along })}
            />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * What the distance along an edge starts at: its middle, or the edge at one end,
 * by name. Where a curve joins the two ends they are both of the one edge, and
 * each is called by its corner.
 */
function MeasuredFrom({
  here,
  way,
  ways,
  corners,
  name,
  focus,
  onPoint,
  onChange,
}: {
  here: StraightEdge;
  way: AlongFrom;
  /** Those this edge has. The one it is measured from can be gone, and is shown to be. */
  ways: readonly AlongFrom[];
  /** How many the outline has, to number them by. */
  corners: number;
  name: (edge: number) => string;
  focus: { readonly onFocus: () => void; readonly onBlur: () => void };
  onPoint: (way: AlongFrom | null) => void;
  onChange: (way: AlongFrom) => void;
}) {
  const { t } = useI18n();
  const { before, after } = here.beside;
  const wordsFor = (each: AlongFrom): string => {
    if (each === 'middle') return t('edge.middle');
    const edge = here.beside[each]?.edge;
    if (edge === undefined) return t('edge.choose');
    if (before?.edge !== after?.edge) return name(edge);
    const corner = each === 'before' ? here.edge : (here.edge + 1) % corners;
    return t('edge.corner', { number: corner + 1 });
  };
  return (
    <div className="field" {...focus}>
      <span className="field-label">{t('edge.measuredFrom')}</span>
      <Select
        testId="edge-measured-from"
        label={t('edge.measuredFrom')}
        value={way}
        options={(ways.includes(way) ? ways : [way, ...ways]).map((each) => ({
          value: each,
          label: wordsFor(each),
          disabled: !ways.includes(each),
        }))}
        onPoint={onPoint}
        onChange={onChange}
      />
    </div>
  );
}

/**
 * How far along the edge, said as a maker reads it and stored as it is measured.
 *
 * From its middle that is right and up, as *Move by* is, where the outline may
 * run the other way: along a top edge, left. In from the edge at one end it is
 * from that corner towards this edge's other one. That is into the leather at an
 * outline's corner, and away from it at a cut-out's, where a hole beside the
 * window would else be a minus from its top.
 */
function DistanceAlong({
  here,
  along,
  onChange,
}: {
  here: StraightEdge;
  along: FromEdge['along'];
  onChange: (along: FromEdge['along']) => void;
}) {
  const { t } = useI18n();
  const run = { x: here.to.x - here.from.x, y: here.to.y - here.from.y };
  // Not `-mm`, which of nought is a nought with a sign.
  const saying = (turned: boolean) => (mm: number) => (turned ? 0 - mm : mm);
  if (along.from === 'side') {
    const { into } = here.beside[along.side] ?? here;
    const inwards = (into.x * run.x + into.y * run.y) * (along.side === 'before' ? 1 : -1);
    const said = saying(inwards < 0);
    return (
      <NumberField
        key="side"
        label={t('edge.fromSide')}
        value={said(along.insetMm)}
        onCommit={(mm) => onChange({ ...along, insetMm: said(mm) })}
      />
    );
  }
  const said = saying(isUpright(here) ? run.y < 0 : run.x < 0);
  return (
    <NumberField
      key="middle"
      label={t('edge.fromMiddle')}
      value={said(along.offsetMm)}
      onCommit={(mm) => onChange({ ...along, offsetMm: said(mm) })}
    />
  );
}

const isUpright = ({ from, to }: StraightEdge): boolean =>
  Math.abs(to.y - from.y) > Math.abs(to.x - from.x);

/** Lights an edge of an outline on the board; none for null, or once its field is gone. */
function useEdgeLight(featureId: string, edge: number | null): void {
  useEffect(() => {
    edgeFocus.set(edge === null ? null : { featureId, edge });
    return () => edgeFocus.set(null);
  }, [featureId, edge]);
}

/**
 * *Keep from an edge*, and *Place freely* once it is: one button, so it still
 * has the focus after a press and the next one takes it back. The hole is where
 * it was either way.
 */
export function EdgeAction({
  store,
  project,
  hole,
}: {
  store: DocumentStore;
  project: Project;
  hole: HardwareHole;
}) {
  const { t } = useI18n();
  const isKept = isFromEdge(hole);
  // Asked again once a gesture settles, not at each of its moves: it looks at
  // every edge of the piece, and cannot be pressed before.
  const settled = useSettled(project, !store.inTransaction);
  const reason = useMemo(
    () => (isKept ? placeFreelyRefusal : placeFromEdgeRefusal)(settled, hole.id),
    [settled, isKept, hole.id],
  );
  return (
    <ReasonedButton
      testId="keep-from-edge"
      reason={reason}
      hint={t(isKept ? 'edge.freeHint' : 'edge.keepHint')}
      onClick={() =>
        store.dispatch(isKept ? placeHardwareFreely(hole.id) : placeHardwareFromEdge(hole.id))
      }
    >
      {t(isKept ? 'edge.free' : 'edge.keep')}
    </ReasonedButton>
  );
}
