import { NO_CORRECTION, isNoCorrection, type ScaleCorrection } from '@leathercad/core';
import type { DocumentStore } from '@leathercad/document';
import {
  PAPER_SIZES,
  countBySeverity,
  type Diagnostic,
  type PaperName,
  type Project,
} from '@leathercad/domain';
import { exportCalibrationPdf } from '@leathercad/export';
import type { PrinterList } from '@leathercad/platform';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { offersPaper } from '../../shared/paper.js';

import { describeFactor } from './calibration.js';
import { CalibrationStep } from './CalibrationStep.js';
import { observePixelRatio, pixelRatio } from './canvasDensity.js';
import { ExportFindings } from './ExportNotice.js';
import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { NotPrinted } from './NotPrinted.js';
import { NumberField } from './NumberField.js';
import { ProjectPaper } from './PaperFields.js';
import { drawPage, openPdf } from './pdfPages.js';
import { writePdf } from './pdfWriter.js';
import { getPlatformHost, refusalOf } from './platformBridge.js';
import { ProblemRows } from './ProblemList.js';
import { leaveOut } from './printSheets.js';
import { describeCounts } from './problemsIndicator.js';
import { SeverityGlyph } from './SeverityGlyph.js';
import { sheetContents } from './sheetContents.js';
import { describeSheets, describeSheetContents } from './sheetWords.js';
import { sheetPlanFor } from './sheets.js';
import { fileErrorText } from './fileErrorText.js';
import { exportReportFor } from './useProjectFile.js';
import { Select } from './Select.js';
import { Spinner } from './Spinner.js';

const MAX_COPIES = 99;
/** How wide the page looked at is drawn, in CSS pixels. */
const PAGE_PX = 520;

/** The PDF, and pdf.js's reading of those bytes. */
interface WrittenPdf {
  readonly bytes: Uint8Array;
  readonly doc: PDFDocumentProxy;
}

type Sending =
  | { readonly kind: 'idle' }
  | { readonly kind: 'sending' }
  | { readonly kind: 'sent'; readonly printer: string; readonly job: string }
  | { readonly kind: 'failed'; readonly printer: string; readonly reason: string };

/**
 * Print (7.6): LeatherCAD's own preview, then the printer — never a viewer's
 * print dialog, whose "fit to printable area" shrank a 100 mm line to 96 mm.
 *
 * **One PDF.** It is written once from the sheet plan the Sheets view draws,
 * pdf.js draws *those bytes* here, and the same bytes go to the printer, or to
 * the file *Save PDF…* writes. Nothing here lays out a sheet, and nothing
 * scales one: the only choices are the ones that cannot change the size of
 * what prints — printer, paper, which way up, which sheets, how many copies.
 * The paper is the project's (`ProjectPaper`), so changing it here is changing
 * it everywhere, and the PDF is written again.
 *
 * Where the app cannot print itself (Windows, the Flatpak, no CUPS) the same
 * preview saves the PDF instead, and says how it must be printed.
 *
 * **The problems come first** (R-06): the list the Problems drawer shows, in
 * its order, before paper or leather is spent. Nothing is refused for them —
 * a warning is the maker's to weigh — and choosing one closes the preview and
 * goes to it, as from the drawer.
 */
export function PrintPreview({
  project,
  store,
  appVersion,
  diagnostics,
  onGoTo,
  lastPrinter,
  onPrinted,
  onSavePdf,
  onClose,
}: {
  project: Project;
  store: DocumentStore;
  appVersion: string;
  /** The one list (X7), as the Problems drawer shows it. */
  diagnostics: readonly Diagnostic[];
  onGoTo: (diagnostic: Diagnostic) => void;
  /** The printer a job was last sent to, on this computer; null when none was. */
  lastPrinter: string | null;
  /** A job was sent to `printer`. */
  onPrinted: (printer: string) => void;
  /** Where printing is not possible here: save these bytes, and close. */
  onSavePdf: (bytes: Uint8Array) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const ids = useId();
  const problems = describeCounts(countBySeverity(diagnostics), i18n);
  const plan = sheetPlanFor(project);
  const { paper } = project.settings;
  const report = useMemo(() => exportReportFor(project), [project]);

  const [printers, setPrinters] = useState<PrinterList | null>(null);
  const [printerName, setPrinterName] = useState('');
  // As Print opened: a job sent from here changes where the next one starts.
  const [remembered] = useState(lastPrinter);
  useEffect(() => {
    getPlatformHost()
      .listPrinters()
      .then(
        (list) => {
          setPrinters(list);
          if (!list.available) return;
          // The last one used, while the system still has it: a printer
          // removed or renamed gives way to the default without a word.
          const last = list.printers.find((p) => p.name === remembered)?.name;
          setPrinterName(last ?? list.defaultPrinter ?? list.printers[0]?.name ?? '');
        },
        () => setPrinters({ available: false, reason: 'no-cups' }),
      );
  }, [remembered]);
  const direct = printers?.available === true && printers.printers.length > 0;
  const printer = direct ? printers.printers.find((p) => p.name === printerName) : undefined;

  // Each printer's correction (7.5), asked for once it is chosen. Print waits
  // for the answer: a sheet sent uncorrected to a calibrated printer is the
  // very error calibration is for. A PDF saved instead has no printer, and so
  // no correction (docs/printing.md §8.2). Null is an answer too: whether the
  // printer was calibrated is not known, so it prints uncorrected, and is said.
  const [corrections, setCorrections] = useState<ReadonlyMap<string, ScaleCorrection | null>>(
    () => new Map(),
  );
  useEffect(() => {
    if (printerName === '' || corrections.has(printerName)) return;
    const remember = (correction: ScaleCorrection | null) =>
      setCorrections((known) => new Map(known).set(printerName, correction));
    getPlatformHost()
      .getPrinterCorrection(printerName)
      .then(remember, () => remember(null));
  }, [printerName, corrections]);
  const known = direct ? corrections.get(printerName) : NO_CORRECTION;
  const correction = known ?? NO_CORRECTION;
  const corrected = known !== undefined && known !== null && !isNoCorrection(known);
  const [calibrating, setCalibrating] = useState(false);
  const calibrateRef = useRef<HTMLButtonElement>(null);
  const wasCalibrating = useRef(false);
  useEffect(() => {
    // Saving or cancelling unmounts the calibration form. Keep focus in the
    // preview so its keyboard controls, including Escape, continue to work.
    if (wasCalibrating.current && !calibrating) calibrateRef.current?.focus();
    wasCalibrating.current = calibrating;
  }, [calibrating]);
  const [correctionFailed, setCorrectionFailed] = useState<string | null>(null);

  // While calibrating, the page looked at is the calibration page, on the
  // project's paper, and the bytes shown are the bytes the step sends (X25).
  const [calibrationPage, setCalibrationPage] = useState<
    | { paper: PaperName; bytes: Uint8Array; doc: PDFDocumentProxy }
    | { paper: PaperName; error: unknown }
    | null
  >(null);
  useEffect(() => {
    if (!calibrating) return;
    const ended = new AbortController();
    void (async () => {
      try {
        const { bytes } = await exportCalibrationPdf(PAPER_SIZES[paper], {
          applicationVersion: appVersion,
          now: () => new Date(),
        });
        const doc = await openPdf(bytes, ended.signal);
        if (!ended.signal.aborted) setCalibrationPage({ paper, bytes, doc });
      } catch (error) {
        if (!ended.signal.aborted) setCalibrationPage({ paper, error });
      }
    })();
    return () => {
      ended.abort();
      // Its document is destroyed with the effect: never show it again (X25).
      setCalibrationPage(null);
    };
  }, [calibrating, paper, appVersion]);
  const calibration = calibrating && calibrationPage?.paper === paper ? calibrationPage : null;

  // The PDF: written once per plan and correction, previewed, then printed or
  // saved. One written for another — the paper just changed — is not shown.
  const { x: correctX, y: correctY } = correction;
  const [written, setWritten] = useState<{
    readonly plan: typeof plan;
    readonly correction: ScaleCorrection;
    readonly result: WrittenPdf | { readonly error: unknown };
  } | null>(null);
  const result =
    written?.plan === plan && written.correction.x === correctX && written.correction.y === correctY
      ? written.result
      : null;
  const pdf = result !== null && 'bytes' in result ? result : null;
  useEffect(() => {
    // The file is written in a worker, then opened by pdf.js in another, and
    // both end with the effect: a plan or a correction that changed, or a
    // preview that closed, does not wait for a file nobody will look at
    // (PERF-002), nor for pdf.js to read one (PERF-013).
    const ended = new AbortController();
    const applied = { x: correctX, y: correctY };
    const settle = (made: WrittenPdf | { readonly error: unknown }): void => {
      if (!ended.signal.aborted) setWritten({ plan, correction: applied, result: made });
    };
    // The print form: every page upright, as printers take paper, and a
    // landscape sheet turned a quarter on it — the one way CUPS prints it
    // whole, at 1:1 (7.6b, docs/printing.md §13) — corrected for the printer
    // when it was calibrated (7.5).
    writePdf(
      { plan, applicationVersion: appVersion, upright: true, correction: applied },
      ended.signal,
    )
      .then(async (bytes) => ({ bytes, doc: await openPdf(bytes, ended.signal) }))
      .then(settle, (error: unknown) => settle({ error }));
    return () => ended.abort();
  }, [plan, appVersion, correctX, correctY]);

  const removeCorrection = async (): Promise<void> => {
    try {
      await getPlatformHost().setPrinterCorrection(printerName, null);
      setCorrections((all) => new Map(all).set(printerName, NO_CORRECTION));
      setCorrectionFailed(null);
    } catch (error) {
      setCorrectionFailed(refusalOf(error));
    }
  };

  const total = plan.sheets.length;
  const [looking, setCurrent] = useState(1);
  const current = Math.min(looking, total);
  // Sheets left out, for one plan: a new plan starts with every sheet in.
  const [leftOut, setOmitted] = useState<{ plan: typeof plan; pages: ReadonlySet<number> }>({
    plan,
    pages: new Set(),
  });
  const omitted = leftOut.plan === plan ? leftOut.pages : new Set<number>();
  const pages = Array.from({ length: total }, (_, i) => i + 1);
  const chosen = direct ? pages.filter((n) => !omitted.has(n)) : pages;

  const [copies, setCopies] = useState(1);
  const [sending, setSending] = useState<Sending>({ kind: 'idle' });
  // What became of a job is said of what was sent: once the maker chooses
  // something else, it would read as if that had gone too.
  const choice = `${printerName}|${String(copies)}|${chosen.join()}`;
  const [answered, setAnswered] = useState({ plan, choice });
  if (answered.plan !== plan || answered.choice !== choice) {
    setAnswered({ plan, choice });
    if (sending.kind !== 'sending') setSending({ kind: 'idle' });
  }
  // A printer not chosen yet is not refused: Print stays disabled without one.
  const paperOffered = offersPaper(printer?.papers ?? null, paper);

  const print = async (bytes: Uint8Array, to: string): Promise<void> => {
    // Print is disabled while the job goes; the frame gives its focus to
    // *Close*, which is what comes next (X19).
    setSending({ kind: 'sending' });
    try {
      const job = await getPlatformHost().printPdf(bytes, {
        printer: to,
        paper,
        pages: chosen,
        copies,
        title: project.name.trim() || t('app.untitled'),
      });
      setSending({ kind: 'sent', printer: to, job });
      onPrinted(to);
    } catch (error) {
      setSending({ kind: 'failed', printer: to, reason: refusalOf(error) });
    }
  };

  const printLabel = t('printPreview.printSheets', { count: chosen.length });
  const canPrint =
    pdf !== null &&
    printer !== undefined &&
    known !== undefined &&
    !calibrating &&
    chosen.length > 0 &&
    paperOffered &&
    sending.kind !== 'sending';

  return (
    <Dialog
      title={t('printPreview.title')}
      kind="acts"
      width="full"
      testId="print-preview"
      className="print-dialog"
      onClose={onClose}
      // While calibrating, Cancel leaves the step, as Escape does: one way out (X25).
      cancel={{
        label: sending.kind === 'sent' && !calibrating ? t('actions.close') : t('actions.cancel'),
        testId: 'print-cancel',
        onClick: calibrating ? () => setCalibrating(false) : onClose,
      }}
      main={
        calibrating
          ? undefined
          : direct || printers === null
            ? {
                label:
                  copies > 1
                    ? t('printPreview.printCopies', { print: printLabel, copies })
                    : printLabel,
                testId: 'print-submit',
                disabled: !canPrint,
                onClick: () => {
                  if (pdf !== null && printer !== undefined) void print(pdf.bytes, printer.name);
                },
              }
            : {
                label: t('printPreview.savePdf'),
                testId: 'print-save-pdf',
                disabled: pdf === null,
                onClick: () => {
                  if (pdf !== null) onSavePdf(pdf.bytes);
                },
              }
      }
      secondary={
        <p className="print-sent" role="status" data-testid="print-result">
          {sending.kind === 'sending' && (
            <>
              <Spinner /> {t('printPreview.sending')}
            </>
          )}
          {sending.kind === 'sent' &&
            t('printPreview.sent', { printer: sending.printer, job: sending.job })}
          {sending.kind === 'failed' &&
            t('printPreview.failed', { printer: sending.printer, reason: sending.reason })}
        </p>
      }
    >
      <div className="print-body">
        {!calibrating && (
          <ol className="print-sheets" aria-label={t('printPreview.sheets')}>
            {sheetContents(plan).map((sheet) => (
              <li
                key={sheet.number}
                className={sheet.number === current ? 'print-sheet current' : 'print-sheet'}
              >
                {direct && (
                  <input
                    type="checkbox"
                    data-testid="print-include"
                    aria-label={t('printPreview.include', { number: sheet.number })}
                    checked={!omitted.has(sheet.number)}
                    onChange={(event) =>
                      setOmitted({
                        plan,
                        pages: leaveOut(plan, omitted, sheet.number, event.target.checked),
                      })
                    }
                  />
                )}
                <button
                  type="button"
                  aria-pressed={sheet.number === current}
                  data-testid="print-sheet"
                  onClick={() => setCurrent(sheet.number)}
                >
                  <span>{t('sheetNumbers.one', { number: sheet.number })}</span>{' '}
                  <span className="print-sheet-on">{describeSheetContents(sheet, i18n)}</span>
                </button>
              </li>
            ))}
          </ol>
        )}

        <div className="print-page" data-testid="print-page">
          {calibrating ? (
            calibration !== null && 'error' in calibration ? (
              <p className="dialog-note">{fileErrorText(calibration.error, t)}</p>
            ) : (
              <PrintPage pdf={calibration?.doc ?? null} number={1} count={1} />
            )
          ) : result !== null && 'error' in result ? (
            <p className="print-status" role="alert" data-testid="print-pdf-failed">
              <SeverityGlyph severity="error" />
              <span>{fileErrorText(result.error, t)}</span>
            </p>
          ) : (
            <PrintPage
              pdf={pdf?.doc ?? null}
              number={current}
              count={total}
              // A landscape sheet lies turned a quarter counter-clockwise on its
              // upright page. Only the view turns it back, so it reads as the
              // Sheets view shows it: what is drawn is still the bytes sent.
              turn={plan.setup.orientation === 'landscape' ? 90 : 0}
            />
          )}
        </div>

        {calibrating && printer !== undefined ? (
          <div className="print-options">
            <CalibrationStep
              printer={printer.name}
              paper={paper}
              canPrint={paperOffered}
              page={calibration !== null && 'bytes' in calibration ? calibration.bytes : null}
              onSaved={(saved) => {
                setCorrections((all) => new Map(all).set(printer.name, saved));
                setCalibrating(false);
              }}
              onCancel={() => setCalibrating(false)}
            />
          </div>
        ) : (
          <div className="print-options">
            {problems !== null && (
              <section
                className="print-problems"
                aria-labelledby={`${ids}problems`}
                data-testid="print-problems-list"
              >
                <h3 id={`${ids}problems`}>{t('printPreview.problems')}</h3>
                <p>{t('printPreview.problemsLead', { counts: problems })}</p>
                <div className="print-problem-rows">
                  <ProblemRows diagnostics={diagnostics} project={project} onGoTo={onGoTo} />
                </div>
              </section>
            )}

            <div className="field">
              <label className="field-label" htmlFor={`${ids}printer`}>
                {t('printPreview.printer')}
              </label>
              {direct ? (
                <Select
                  id={`${ids}printer`}
                  testId="print-printer"
                  label={t('printPreview.printer')}
                  value={printerName}
                  options={printers.printers.map((p) => ({ value: p.name, label: p.name }))}
                  onChange={setPrinterName}
                />
              ) : printers === null ? (
                // Asking CUPS takes a second or two: say so, rather than an
                // empty Printer and a Print button disabled for no stated reason.
                // It says no more than that: CUPS does not say how far it is.
                <p id={`${ids}printer`} className="print-busy" data-testid="print-finding-printers">
                  <Spinner /> {t('printPreview.findingPrinters')}
                </p>
              ) : (
                <p id={`${ids}printer`} data-testid="print-unavailable">
                  {printers.available
                    ? t('printPreview.noPrinters')
                    : t(`printPreview.unavailable.${printers.reason}`)}
                </p>
              )}
            </div>

            {printer !== undefined && known !== undefined && (
              // Calibration (7.5): the chosen printer's correction, if it
              // has one, and the way to measure it.
              <div className="print-correction" data-testid="print-correction">
                {corrected && (
                  <p data-testid="print-corrected">
                    {t('calibration.corrected', {
                      x: describeFactor(known.x, i18n.locale),
                      y: describeFactor(known.y, i18n.locale),
                    })}
                  </p>
                )}
                {known === null && (
                  <p
                    className="print-status warning"
                    role="alert"
                    data-testid="print-correction-unknown"
                  >
                    <SeverityGlyph severity="warning" />
                    <span>{t('calibration.unknown')}</span>
                  </p>
                )}
                <button
                  type="button"
                  className="tool"
                  data-testid="print-calibrate"
                  ref={calibrateRef}
                  onClick={() => setCalibrating(true)}
                >
                  {corrected ? t('calibration.again') : t('calibration.calibrate')}
                </button>
                {corrected && (
                  <button
                    type="button"
                    className="tool"
                    data-testid="print-remove-correction"
                    onClick={() => void removeCorrection()}
                  >
                    {t('calibration.remove')}
                  </button>
                )}
                {correctionFailed !== null && (
                  <p className="print-status warning" role="alert">
                    <SeverityGlyph severity="warning" />
                    <span>{t('calibration.saveFailed', { reason: correctionFailed })}</span>
                  </p>
                )}
              </div>
            )}

            <ProjectPaper project={project} store={store} testPrefix="print-" />

            {direct && (
              // A count, as a dimension's Decimals is: no unit, no sums, and
              // none of Chromium's spin buttons (U.20). Clamped, not refused.
              <NumberField
                label={t('printPreview.copies')}
                value={copies}
                min={1}
                precision={0}
                suffix=""
                onCommit={(value) => setCopies(Math.min(MAX_COPIES, Math.round(value)))}
              />
            )}

            <div className="field">
              <span className="field-label">{t('printPreview.sheets')}</span>
              <span className="field-value" data-testid="print-summary">
                {chosen.length === total
                  ? describeSheets(plan, t)
                  : t('printPreview.someSheets', {
                      chosen: chosen.length,
                      sheets: describeSheets(plan, t),
                    })}
              </span>
            </div>

            <NotPrinted project={project} on="paper" />

            {direct ? (
              <p className="print-status ok" data-testid="print-no-scaling">
                <Icon of="check" size={14} />
                <span>
                  {/* "No scaling" would contradict the corrected line above it. */}
                  <b>
                    {t(corrected ? 'printPreview.noScalingCorrected' : 'printPreview.noScaling')}
                  </b>{' '}
                  {t(
                    corrected
                      ? 'printPreview.noScalingCorrectedDetail'
                      : 'printPreview.noScalingDetail',
                  )}
                </span>
              </p>
            ) : (
              printers !== null && (
                <p className="print-status warning" data-testid="print-actual-size">
                  <SeverityGlyph severity="warning" />
                  <span>{t('printPreview.actualSize')}</span>
                </p>
              )
            )}
            {direct && !paperOffered && (
              <p className="print-status warning" role="alert" data-testid="print-paper-missing">
                <SeverityGlyph severity="warning" />
                <span>{t('printPreview.paperMissing', { printer: printerName, paper })}</span>
              </p>
            )}
            <p className="dialog-note">{t('printPreview.measure')}</p>

            {report !== null && <ExportFindings report={report} withCounts={false} />}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/**
 * The page looked at, and the only drawing of a sheet Print has (U.29): one
 * page of the PDF itself, drawn by pdf.js from the bytes that are sent (ADR
 * 0019), its view turned `turn` degrees clockwise. Until the PDF is written it
 * says so, and no more: nothing knows how far it has come.
 */
function PrintPage({
  pdf,
  number,
  count,
  turn = 0,
}: {
  pdf: PDFDocumentProxy | null;
  number: number;
  count: number;
  turn?: number;
}) {
  const { t } = useI18n();
  const dpr = useSyncExternalStore(observePixelRatio, pixelRatio);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null || pdf === null) return;
    const abort = new AbortController();
    drawPage(pdf, number, canvas, PAGE_PX, dpr, abort.signal, turn).catch(() => undefined);
    return () => abort.abort();
  }, [pdf, number, turn, dpr]);
  if (pdf === null) {
    return (
      <p className="print-busy" role="status" data-testid="print-preparing">
        <Spinner /> {t('printPreview.loading')}
      </p>
    );
  }
  return (
    <canvas
      ref={ref}
      className="print-canvas"
      role="img"
      aria-label={t('status.sheetOf', { number, count })}
      data-page={number}
    />
  );
}
