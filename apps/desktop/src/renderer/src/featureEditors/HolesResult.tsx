import {
  MIN_HOLES_IN_A_SET,
  type Feature,
  type Severity,
  type StitchHoles,
} from '@leathercad/domain';

import { TOOL_UNIT } from '../../../shared/lengths.js';
import { useI18n } from '../i18n.js';
import { Icon } from '../icons/Icon.js';
import { Quantity } from '../Quantity.js';
import { SeverityGlyph } from '../SeverityGlyph.js';
import {
  describeSpacing,
  formatRuns,
  formatSpacing,
  spacingAgainstPitch,
  spacingGlyph,
} from '../spacing.js';

/**
 * What the iron and the policy came out as: how many holes, how far apart, and
 * the runs between the corners.
 *
 * "How many holes did that give me, and did the spacing come out near my iron"
 * is a question asked on every project, and answering it is the reason this is
 * not a vector editor. So it stands under a heading of its own, apart from what
 * was typed to get it. Spacing that matches the pitch is ticked where it is
 * read; one that does not takes a line, to say which way it went and by how
 * much (R-05).
 */
export function HolesResult({
  feature,
  holes,
  reported,
}: {
  feature: Feature;
  holes: StitchHoles;
  /** Problems' severity for this set's spacing, if it reports one. */
  reported: Severity | undefined;
}) {
  const { t } = useI18n();
  const op = feature.source.kind === 'derived' ? feature.source.op : null;
  // Only a set punched with an iron has a pitch to come out near, and fewer
  // than two holes have no spacing: Problems says so.
  const check =
    op?.type === 'stitch-holes' && holes.count >= MIN_HOLES_IN_A_SET
      ? spacingAgainstPitch(holes.achievedPitchMm, op.pitchMm)
      : null;
  const glyph = check === null ? null : spacingGlyph(check, reported);
  const ticked = glyph === 'check';
  return (
    <section className="panel-group" data-testid="holes-result">
      <h3 className="panel-heading">{t('properties.result')}</h3>
      <div className="cells">
        <div className="readout">
          <span>{t('editor.holeCount')}</span>
          <b data-testid="hole-count">{holes.count}</b>
        </div>
        <div className="readout">
          <span>{t('editor.spacing')}</span>
          <span className="readout-line">
            <b data-testid="achieved-spacing">
              <Quantity of={`${formatSpacing(holes.achievedPitchMm)} ${TOOL_UNIT}`} />
            </b>
            {check !== null && ticked && (
              <span
                className="readout-ok"
                data-testid="spacing-line"
                data-check={check.kind}
                data-glyph={glyph}
              >
                <Icon of="check" size={14} />
                <span className="visually-hidden">{describeSpacing(check, t)}</span>
              </span>
            )}
          </span>
        </div>
        {holes.runs.length > 1 && (
          <div className="readout wide">
            <span>{t('editor.runs')}</span>
            <b data-testid="hole-runs">{formatRuns(holes.runs)}</b>
          </div>
        )}
        {check !== null && glyph !== null && !ticked && (
          <p
            className="spacing-line"
            data-testid="spacing-line"
            data-check={check.kind}
            data-glyph={glyph}
          >
            {glyph === 'stretched' || glyph === 'squeezed' ? (
              <Icon of={glyph} size={14} />
            ) : (
              <SeverityGlyph severity={glyph} />
            )}
            {describeSpacing(check, t)}
          </p>
        )}
      </div>
    </section>
  );
}
