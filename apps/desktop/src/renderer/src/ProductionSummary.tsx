import { productionSummary, type PartId, type Project } from '@leathercad/domain';
import { useEffect, useMemo, useState } from 'react';

import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import type { IconName } from './icons/names.js';
import { PieceThumbnail } from './PanelFold.js';
import {
  productionRows,
  productionSheet,
  productionText,
  type ProductionFigure,
} from './productionText.js';
import { Quantity } from './Quantity.js';
import { resolvedFor } from './sheets.js';
import { Tooltip } from './Tooltip.js';

/** Each figure's icon: what is cut, punched, sewn with and bought. */
const FIGURE_ICON: Readonly<Record<ProductionFigure['id'], IconName>> = {
  pieces: 'scissors',
  holes: 'holes',
  thread: 'spool',
  leather: 'hide',
};

/**
 * What to cut, punch and buy, with nothing selected (9.12): four figures at a
 * glance, then the cut list. Computed from the pattern on every render, never
 * stored; *Copy* writes the same facts with every word spelled out.
 */
export function ProductionSummary({ project, name }: { project: Project; name: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const summary = useMemo(() => productionSummary(resolvedFor(project)), [project]);
  const sheet = useMemo(() => productionSheet(summary, i18n), [summary, i18n]);
  const [outcome, setOutcome] = useState<'copied' | 'failed' | null>(null);

  useEffect(() => {
    if (outcome === null) return;
    const timer = setTimeout(() => setOutcome(null), 2000);
    return () => clearTimeout(timer);
  }, [outcome]);

  const copy = () => {
    navigator.clipboard.writeText(productionText(name, productionRows(summary, i18n), i18n)).then(
      () => setOutcome('copied'),
      () => setOutcome('failed'),
    );
  };

  // A list read at the cutting mat: the shape says which piece before its name does.
  const partOf = (id: PartId) => {
    const part = project.parts.find((each) => each.id === id);
    return part === undefined ? null : <PieceThumbnail project={project} part={part} />;
  };

  return (
    <section className="production" data-testid="production-summary">
      <div className="panel-heading">
        <h3>{t('production.heading')}</h3>
        <Tooltip text={t('production.copySummary')}>
          <button
            type="button"
            className="heading-action"
            data-testid="production-copy"
            aria-label={outcome === null ? t('production.copySummary') : undefined}
            onClick={copy}
          >
            <Icon of={outcome === 'copied' ? 'check' : 'duplicate'} size={14} />
            {t(outcome === 'copied' ? 'production.copied' : 'production.copy')}
          </button>
        </Tooltip>
        <span role="status" className="visually-hidden" data-testid="production-copy-status">
          {outcome === null
            ? ''
            : t(outcome === 'copied' ? 'production.copied' : 'production.copyFailed')}
        </span>
      </div>

      <div className="cells production-figures">
        {sheet.figures.map((figure) => (
          <Tooltip key={figure.id} text={figure.tip}>
            <div className="production-figure" tabIndex={0} data-testid={`production-${figure.id}`}>
              <Icon of={FIGURE_ICON[figure.id]} />
              <span className="production-value">
                <Quantity of={figure.value} />
              </span>
              <span className="production-caption">{figure.caption}</span>
            </div>
          </Tooltip>
        ))}
      </div>

      <div className="production-list" data-testid="production-cut-list">
        <h4 className="panel-heading">{t('production.cutList')}</h4>
        <ul className="cells">
          {sheet.cutList.map((line) => (
            <li key={line.partId} className="production-line">
              {partOf(line.partId)}
              <span className="production-line-name">{line.name}</span>
              {line.mirrored !== null && (
                <Tooltip text={line.mirrored}>
                  <span className="production-mirrored" role="img" aria-label={line.mirrored}>
                    <Icon of="mirror-lr" size={14} />
                  </span>
                </Tooltip>
              )}
              <span className="production-line-quantity">{line.quantity}</span>
            </li>
          ))}
        </ul>
      </div>

      {sheet.hardware.length > 0 && (
        <div className="production-list" data-testid="production-hardware">
          <h4 className="panel-heading">{t('production.hardware')}</h4>
          <ul className="cells">
            {/* By place: a maker may call a thing what the app calls a hole with no name. */}
            {sheet.hardware.map((line, index) => (
              <li key={index} className="production-line">
                <span className="production-line-name">{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
