import type { Project } from '@leathercad/domain';
import {
  EXPORT_INTENTS,
  EXPORT_PRESETS,
  EXPORT_ROLES,
  STITCH_HOLE_MARKER_DIAMETER_MM,
  drawingBoundsOf,
  intentOf,
  type ExportRole,
} from '@leathercad/export';
import { useId, useMemo } from 'react';

import { reading, toolSize, typed } from '../../shared/lengths.js';
import { Dialog } from './Dialog.js';
import { overlappingExportParts, withRole } from './exportChoice.js';
import { useI18n } from './i18n.js';
import { drawingSceneFor, resolvedFor } from './sheets.js';
import type { DrawingFormat } from './useProjectFile.js';

/**
 * What goes into an SVG or a DXF before it is written (6.4): an intent, which
 * chooses the layers, and the layers, which the maker may then adjust.
 *
 * It reports and does not compute: the roles are a preset's or the maker's, the
 * scene is the one the file is written from, and the page it shows is that
 * scene's own box. The choice lives in the app's preferences — the caller owns
 * it — and never in the project.
 */
export function ExportDialog({
  project,
  format,
  roles,
  onRoles,
  onExport,
  onCancel,
}: {
  project: Project;
  format: DrawingFormat;
  roles: readonly ExportRole[];
  onRoles: (roles: readonly ExportRole[]) => void;
  onExport: () => void;
  onCancel: () => void;
}) {
  const { t, list } = useI18n();
  const ids = useId();

  const page = useMemo(() => drawingBoundsOf(drawingSceneFor(project, roles)), [project, roles]);
  const overlaps = useMemo(
    () => overlappingExportParts(resolvedFor(project), roles),
    [project, roles],
  );
  const intent = intentOf(roles);

  return (
    <Dialog
      title={t('exportDialog.title', { format: t(`file.${format}`) })}
      kind="acts"
      testId="export-dialog"
      className="export-dialog"
      onClose={onCancel}
      cancel={{ testId: 'export-cancel' }}
      main={{
        label: t(overlaps.length > 0 ? 'exportDialog.exportAnyway' : 'exportDialog.export'),
        testId: 'export-go',
        describedBy: overlaps.length > 0 ? `${ids}overlap` : undefined,
        disabled: page === null,
        onClick: onExport,
      }}
    >
      <p>{t('exportDialog.intro')}</p>

      <div className="export-groups">
        <fieldset>
          <legend>{t('exportDialog.intent')}</legend>
          {EXPORT_INTENTS.map((each) => (
            <label key={each} className="export-choice">
              <input
                type="radio"
                name={`${ids}intent`}
                data-testid={`export-intent-${each}`}
                checked={intent === each}
                aria-describedby={`${ids}${each}`}
                onChange={() => onRoles(EXPORT_PRESETS[each])}
              />
              <span>
                {t(`exportDialog.intents.${each}.name`)}
                <span id={`${ids}${each}`} className="dialog-note export-note">
                  {t(`exportDialog.intents.${each}.note`)}
                </span>
              </span>
            </label>
          ))}
          {intent === null && (
            <p className="export-custom" data-testid="export-custom">
              {t('exportDialog.custom')}
            </p>
          )}
        </fieldset>

        <fieldset>
          <legend>{t('exportDialog.layers')}</legend>
          {EXPORT_ROLES.map((role) => (
            <label key={role} className="export-choice">
              <input
                type="checkbox"
                data-testid={`export-layer-${role}`}
                checked={roles.includes(role)}
                aria-describedby={role === 'stitch-holes' ? `${ids}holes` : undefined}
                onChange={(event) => onRoles(withRole(roles, role, event.target.checked))}
              />
              {role === 'stitch-holes' ? (
                <span>
                  {t(`exportDialog.roles.${role}`)}
                  {/* A cutter would make them that size: say so before it does. */}
                  <span
                    id={`${ids}holes`}
                    className="dialog-note export-note"
                    data-testid="export-holes-note"
                  >
                    {t('exportDialog.stitchHolesNote', {
                      size: toolSize(typed(STITCH_HOLE_MARKER_DIAMETER_MM)),
                    })}
                  </span>
                </span>
              ) : (
                t(`exportDialog.roles.${role}`)
              )}
            </label>
          ))}
        </fieldset>
      </div>

      <p className="export-page" data-testid="export-page" aria-live="polite">
        {page === null
          ? t('exportDialog.nothing')
          : t('exportDialog.page', {
              width: reading(page.maxX - page.minX),
              height: reading(page.maxY - page.minY),
            })}
      </p>

      {overlaps.length > 0 && (
        <p
          id={`${ids}overlap`}
          className="export-overlap"
          data-testid="export-overlap"
          role="status"
        >
          {t('exportDialog.overlap', { parts: list(overlaps.map((part) => part.name)) })}
        </p>
      )}
    </Dialog>
  );
}
