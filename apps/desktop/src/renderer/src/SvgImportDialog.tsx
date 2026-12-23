import type { DrawnPiece } from '@leathercad/document';
import type { SvgElement } from '@leathercad/import';
import { useId, useMemo, useState } from 'react';

import { Dialog } from './Dialog.js';
import { bare, toolSize, written } from '../../shared/lengths.js';
import { useI18n } from './i18n.js';
import {
  contentsText,
  DENSITIES,
  densityOf,
  leftOutLines,
  readSvg,
  refusalText,
  type Density,
  type SvgReading,
} from './svgImport.js';
import { overallOf, templatePreview } from './templatePreview.js';

/** Where the maker chose to put the pieces. */
export type ImportTarget = 'open' | 'new';

/**
 * The import preview (9.20b): an SVG's pieces as they will arrive, at the
 * size they will be cut, the scale that size came from, and what was left
 * out, by kind and count. Nothing reaches a project until *Import*: then one
 * command, one undo step, into the open project or a new one.
 *
 * A file with no unit asks for its density, with nothing chosen unless the
 * file says who drew it: the size is never guessed.
 */
export function SvgImportDialog({
  tree,
  name,
  canImportIntoOpen,
  onImport,
  onCancel,
}: {
  tree: SvgElement;
  /** The file's name, which names the pieces. */
  name: string;
  /** False on the start screen, with no project open. */
  canImportIntoOpen: boolean;
  onImport: (pieces: readonly DrawnPiece[], target: ImportTarget) => void;
  onCancel: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const ids = useId();
  const [density, setDensity] = useState<Density | null>(() => densityOf(tree));
  const reading = useMemo(() => readSvg(tree, name, density), [tree, name, density]);
  const asksDensity =
    reading.kind === 'needs-density' || (reading.kind === 'read' && reading.scale !== 'file');
  const pieces = reading.kind === 'read' ? reading.pieces : [];

  return (
    <Dialog
      title={t('svgImport.title', { name })}
      kind="acts"
      testId="svg-import-dialog"
      className="export-dialog"
      onClose={onCancel}
      cancel={{ testId: 'svg-import-cancel' }}
      secondary={
        canImportIntoOpen ? (
          <button
            type="button"
            className="tool"
            data-testid="svg-import-new"
            disabled={pieces.length === 0}
            onClick={() => onImport(pieces, 'new')}
          >
            {t('svgImport.asNew')}
          </button>
        ) : undefined
      }
      // With no project open, a new one is the only place to put them.
      main={
        canImportIntoOpen
          ? {
              label: t('svgImport.intoProject'),
              testId: 'svg-import-open',
              disabled: pieces.length === 0,
              onClick: () => onImport(pieces, 'open'),
            }
          : {
              label: t('svgImport.asNew'),
              testId: 'svg-import-new',
              disabled: pieces.length === 0,
              onClick: () => onImport(pieces, 'new'),
            }
      }
    >
      {asksDensity && (
        <fieldset>
          <legend>{t('svgImport.askDensity')}</legend>
          {DENSITIES.map((each) => (
            <label key={each} className="export-choice">
              <input
                type="radio"
                name={`${ids}density`}
                data-testid={`svg-import-density-${String(each)}`}
                checked={density === each}
                onChange={() => setDensity(each)}
              />
              <span>{t(each === 96 ? 'svgImport.scale96' : 'svgImport.scale72')}</span>
            </label>
          ))}
        </fieldset>
      )}
      {reading.kind === 'refused' && <p role="alert">{refusalText(reading.error, i18n)}</p>}
      {reading.kind === 'read' && <Preview reading={reading} />}
    </Dialog>
  );
}

function Preview({ reading }: { reading: Extract<SvgReading, { kind: 'read' }> }) {
  const i18n = useI18n();
  const { t, units } = i18n;
  const drawing = useMemo(
    () => templatePreview(reading.project, 360, 200, { dimensionsIn: units.length }),
    [reading.project, units.length],
  );
  const overall = overallOf(reading.project);
  const contents = contentsText(reading.pieces, i18n);
  const leftOut = leftOutLines(reading, i18n);
  const count = reading.pieces.length;

  if (count === 0) return <p data-testid="svg-import-empty">{t('svgImport.noPieces')}</p>;
  return (
    <>
      <span className="template-preview large" aria-hidden="true">
        {drawing !== null && <img src={drawing} alt="" width={360} height={200} />}
      </span>
      <dl className="template-facts" data-testid="svg-import-facts">
        {overall !== null && (
          <>
            <dt>{t('svgImport.size')}</dt>
            <dd data-testid="svg-import-size">
              {t('svgImport.sizeValue', {
                width: bare(written(overall.width, 1, 1)),
                height: written(overall.height, 1, 1),
              })}
            </dd>
          </>
        )}
        <dt>{t('svgImport.scale')}</dt>
        <dd>
          {t(
            reading.scale === 'file'
              ? 'svgImport.scaleFile'
              : reading.scale === 96
                ? 'svgImport.scale96'
                : 'svgImport.scale72',
          )}
        </dd>
        <dt>{t('svgImport.pieces')}</dt>
        <dd data-testid="svg-import-pieces">{t('svgImport.piecesValue', { count })}</dd>
        {contents !== null && (
          <>
            <dt>{t('svgImport.contents')}</dt>
            <dd data-testid="svg-import-contents">{contents}</dd>
          </>
        )}
      </dl>
      {reading.pattern.likelyHoles.map((row, index) => (
        <p key={index} data-testid="svg-import-holes">
          {t('svgImport.holes', {
            count: row.count,
            diameter: toolSize(written(row.diameterMm, 1, 1)),
          })}
        </p>
      ))}
      {leftOut.length > 0 && (
        <section className="dialog-group" data-testid="svg-import-left-out">
          <div className="dialog-part">{t('svgImport.leftOutTitle')}</div>
          <ul>
            {leftOut.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      <p className="dialog-note">{t('svgImport.rolesNote')}</p>
    </>
  );
}
