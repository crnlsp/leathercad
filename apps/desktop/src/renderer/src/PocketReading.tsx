import { useMemo, type ReactNode } from 'react';
import { pocketSize } from '@leathercad/domain';
import type { Path } from '@leathercad/geometry';

import { written } from '../../shared/lengths.js';
import { useI18n } from './i18n.js';
import { Quantity } from './Quantity.js';
import { HelpTip } from './Tooltip.js';

/**
 * The same domain reading in Properties and beside the selected stitching.
 * Nothing at all for stitching that makes no pocket — a strap's straight run
 * is the commonest open line, and a note there would only be noise — unless
 * the maker said what it holds (`stated`): then Properties keeps the section,
 * with no reading, so the requirement can be seen and taken away (9.14b) —
 * also while the stitch line fails to build and there is no path (Q49).
 */
export function PocketReading({
  path,
  compact = false,
  stated = false,
  children,
}: {
  path: Path | null;
  compact?: boolean;
  stated?: boolean;
  /** What the pocket holds, under the reading in Properties. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const size = useMemo(() => (path === null ? null : pocketSize(path)), [path]);
  if (size === null && (compact || !stated)) return null;
  if (compact && size !== null)
    return (
      <div className="pocket-summary" data-testid="pocket-summary">
        <dl className="pocket-dimensions">
          <div>
            <dt>{t('pocket.width')}</dt>
            <dd data-testid="pocket-width">
              {t('pocket.value', { value: written(size.widthMm) })}
            </dd>
          </div>
          <div>
            <dt>{t('pocket.depth')}</dt>
            <dd data-testid="pocket-depth">
              {t('pocket.value', { value: written(size.depthMm) })}
            </dd>
          </div>
        </dl>
      </div>
    );
  return (
    <section className="panel-group" data-testid="pocket-reading" aria-label={t('pocket.title')}>
      <h3 className="panel-heading">
        {t('pocket.title')}
        {size !== null && <HelpTip text={t('pocket.note')} />}
      </h3>
      <div className="cells">
        {size !== null && (
          <>
            <div className="readout">
              <span>{t('pocket.across')}</span>
              <b data-testid="pocket-width">
                <Quantity of={t('pocket.value', { value: written(size.widthMm) })} />
              </b>
            </div>
            <div className="readout">
              <span>{t('pocket.down')}</span>
              <b data-testid="pocket-depth">
                <Quantity of={t('pocket.value', { value: written(size.depthMm) })} />
              </b>
            </div>
          </>
        )}
        {children}
      </div>
    </section>
  );
}
