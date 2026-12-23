import type { DocumentStore } from '@leathercad/document';
import type { Project } from '@leathercad/domain';
import {
  EXPORT_INTENTS,
  EXPORT_PRESETS,
  EXPORT_ROLES,
  STITCH_HOLE_MARKER_DIAMETER_MM,
  drawingBoundsOf,
  intentOf,
  isScaleCheckOnly,
  type ExportRole,
} from '@leathercad/export';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { reading, toolSize, typed } from '../../shared/lengths.js';
import { Dialog } from './Dialog.js';
import { overlappingExportParts, withRole } from './exportChoice.js';
import { fileErrorText } from './fileErrorText.js';
import { useI18n } from './i18n.js';
import { NotPrinted } from './NotPrinted.js';
import { ProjectPaper } from './PaperFields.js';
import { Select } from './Select.js';
import { drawingSceneFor, resolvedFor, sheetPlanFor } from './sheets.js';
import { describeSheets } from './sheetWords.js';
import { Spinner } from './Spinner.js';
import type { ExportFormat, ExportOutcome, ExportReport } from './useProjectFile.js';

const FORMATS: readonly ExportFormat[] = ['pdf', 'svg', 'dxf'];

/**
 * The one way to make a file (U.30): PDF, SVG or DXF, and what goes into it.
 *
 * A PDF is paper, so it asks which: the project's own, through the control
 * Print and Sheets use (U.29), so a change here is a change to the project. An
 * SVG or a DXF is a drawing for a machine, so it asks for an intent, which
 * chooses the layers, and the layers, which the maker may then adjust (6.4).
 *
 * It reports and does not compute: the roles are a preset's or the maker's, the
 * scene is the one the file is written from, and the page it shows is that
 * scene's own box. The layers live in the app's preferences — the caller owns
 * them — and never in the project.
 *
 * It stays open until a file is written: a cancelled save changes nothing, and
 * a failed one is said here. Closing it ends a PDF still being written.
 */
export function ExportDialog({
  project,
  store,
  initialFormat,
  roles,
  onRoles,
  onExport,
  onWritten,
  onCancel,
}: {
  project: Project;
  store: DocumentStore;
  initialFormat: ExportFormat;
  roles: readonly ExportRole[];
  onRoles: (roles: readonly ExportRole[]) => void;
  /** Asks where, then writes; `onWriting` once there is a place to write to. */
  onExport: (
    format: ExportFormat,
    signal: AbortSignal,
    onWriting: () => void,
  ) => Promise<ExportOutcome>;
  onWritten: (report: ExportReport | null) => void;
  onCancel: () => void;
}) {
  const { t, list } = useI18n();
  const ids = useId();
  const [format, setFormat] = useState(initialFormat);
  const drawing = format !== 'pdf';
  const plan = sheetPlanFor(project);

  const page = useMemo(
    () => (drawing ? drawingBoundsOf(drawingSceneFor(project, roles)) : null),
    [drawing, project, roles],
  );
  const overlaps = useMemo(
    () => (drawing ? overlappingExportParts(resolvedFor(project), roles) : []),
    [drawing, project, roles],
  );
  const intent = intentOf(roles);

  const running = useRef<AbortController | null>(null);
  // Busy from *Export…* to the answer, the save dialog included; writing only
  // once a place has been chosen, which is when there is something to say.
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const [failure, setFailure] = useState<{ readonly error: unknown } | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const write = async (): Promise<void> => {
    // One file at a time: a second Enter while one is written is not a second.
    if (running.current !== null) return;
    const run = new AbortController();
    running.current = run;
    setBusy(true);
    setFailure(null);
    const outcome = await onExport(format, run.signal, () => setWriting(true));
    if (run.signal.aborted) return;
    running.current = null;
    setBusy(false);
    setWriting(false);
    if (outcome.kind === 'written') onWritten(outcome.report);
    else if (outcome.kind === 'failed') setFailure({ error: outcome.error });
  };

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
        disabled: drawing && page === null,
        onClick: () => void write(),
      }}
      secondary={
        <p className="export-status" role="status" data-testid="export-status">
          {writing && (
            <>
              <Spinner /> {t('exportDialog.writing')}
            </>
          )}
        </p>
      }
    >
      {/* Still until the export ends: the file is of what was chosen when it began. */}
      <fieldset className="export-fields" disabled={busy}>
        <div className="field">
          <span className="field-label">{t('exportDialog.format')}</span>
          <Select
            testId="export-format"
            label={t('exportDialog.format')}
            value={format}
            options={FORMATS.map((each) => ({ value: each, label: t(`file.${each}`) }))}
            onChange={(next) => {
              setFormat(next);
              setFailure(null);
            }}
          />
        </div>
        {drawing ? (
          <>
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
          </>
        ) : (
          <>
            <p>{t('exportDialog.pdfIntro')}</p>
            <ProjectPaper project={project} store={store} testPrefix="export-" />
            {isScaleCheckOnly(plan) && (
              <div className="field">
                <span className="field-label">{t('printPreview.sheets')}</span>
                <span className="field-value" data-testid="export-sheets">
                  {describeSheets(plan, t)}
                </span>
              </div>
            )}
          </>
        )}
        <NotPrinted project={project} on={drawing ? 'file' : 'paper'} />
      </fieldset>

      {failure !== null && (
        <p className="export-failure" role="alert" data-testid="export-failure">
          {fileErrorText(failure.error, t)}
        </p>
      )}
    </Dialog>
  );
}
