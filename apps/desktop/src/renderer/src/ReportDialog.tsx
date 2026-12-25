import type { ProblemReport, ReportFacts, ReportOutcome } from '@leathercad/platform';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { REPORT_TEXT_LIMIT } from '../../shared/report.js';
import { Dialog } from './Dialog.js';
import { fileErrorText } from './fileErrorText.js';
import { useI18n } from './i18n.js';
import { encodeProject } from './lcpEncoder.js';
import type { LcpJob } from './lcpJob.js';
import { getPlatformHost } from './platformBridge.js';
import { outcomeWords, type OutcomeWords } from './problemReport.js';

/** The window's picture, and it as an address an `img` may show. */
export interface WindowPicture {
  readonly bytes: Uint8Array;
  readonly url: string;
}

/** What the maker has typed, kept while the app runs (U.36). */
export interface ReportDraft {
  readonly kind: ProblemReport['kind'];
  readonly what: string;
  readonly steps: string;
}

export const NO_DRAFT: ReportDraft = { kind: 'problem', what: '', steps: '' };

/**
 * *Report a problem* (U.36): the maker's words, what goes with them, shown,
 * and *Continue on GitHub*. The app sends nothing (ADR 0015): the ticked files
 * are saved as one `.zip` for the maker to drag onto the issue page. A failure
 * leaves the dialog open with the words and the reason.
 */
export function ReportDialog({
  picture,
  project,
  draft,
  onDraft,
  onClose,
}: {
  /** Taken as *Report a problem* was chosen; null where none could be. */
  picture: WindowPicture | null;
  /** The project on the board, to be written; null on the start screen. */
  project: (() => LcpJob) | null;
  /** What was typed before the dialog last closed. */
  draft: ReportDraft;
  /** The words as they are now; `NO_DRAFT` once the issue page has opened. */
  onDraft: (draft: ReportDraft) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const [kind, setKind] = useState(draft.kind);
  const [what, setWhat] = useState(draft.what);
  const [steps, setSteps] = useState(draft.steps);
  const [attach, setAttach] = useState({ picture: true, project: false, log: false });
  const [facts, setFacts] = useState<ReportFacts | null>(null);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<OutcomeWords | null>(null);
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);
  const whatRef = useRef<HTMLTextAreaElement>(null);
  const saidRef = useRef<HTMLDivElement>(null);
  const pictureRef = useRef<HTMLButtonElement>(null);
  /** The picture is shown large, in place of the report. */
  const [large, setLarge] = useState(false);
  const bug = kind === 'problem';

  useEffect(() => {
    void getPlatformHost()
      .getReportFacts()
      .then(setFacts)
      .catch(() => undefined);
  }, []);
  useEffect(() => onDraft({ kind, what, steps }), [kind, what, steps, onDraft]);
  useEffect(() => {
    // In braces: Chromium returns a promise, which React would call as a cleanup.
    void saidRef.current?.scrollIntoView({ block: 'nearest' });
    // *Close* is now the main button, and the one that had the focus is gone.
    if (said?.tone === 'done' && document.activeElement === document.body) {
      const dialog = saidRef.current?.closest('[aria-modal="true"]');
      dialog?.querySelector<HTMLElement>('[data-testid="report-close"]')?.focus();
    }
  }, [said]);

  const done = said?.tone === 'done';
  const showSmall = (): void => {
    flushSync(() => setLarge(false));
    pictureRef.current?.focus();
  };

  const words = (): ProblemReport => ({
    kind,
    what,
    steps,
    picture: null,
    project: null,
    log: false,
  });

  const send = async (): Promise<void> => {
    setSending(true);
    setSaid(null);
    setCopied(null);
    let outcome: ReportOutcome;
    try {
      outcome = await getPlatformHost().sendReport(
        bug
          ? {
              ...words(),
              picture: attach.picture ? (picture?.bytes ?? null) : null,
              // The project as the board has it, unsaved changes and all;
              // the file on disk is not touched, and it stays unsaved.
              project: attach.project && project !== null ? await encodeProject(project()) : null,
              log: attach.log,
            }
          : words(),
      );
      // The system's error, in the words the app has for it everywhere else.
      if (outcome.kind === 'zip-failed') {
        outcome = { ...outcome, reason: fileErrorText(new Error(outcome.reason), t) };
      }
    } catch (error) {
      outcome = { kind: 'zip-failed', reason: fileErrorText(error, t) };
    }
    setSending(false);
    if (outcome.kind === 'opened') onDraft(NO_DRAFT);
    const next = outcomeWords(outcome);
    if (next === null) onClose();
    else setSaid(next);
  };

  const copy = (): void => {
    setCopied(null);
    void getPlatformHost()
      .copyReport(words())
      .then(
        () => setCopied('copied'),
        () => setCopied('failed'),
      );
  };

  const field = (name: 'what' | 'steps') => ({
    id: `${ids}${name}`,
    'data-testid': `report-${name}`,
    maxLength: REPORT_TEXT_LIMIT,
  });

  const choice = (name: keyof typeof attach, label: string, note?: string) => (
    <label className="export-choice">
      <input
        type="checkbox"
        data-testid={`report-attach-${name}`}
        checked={attach[name]}
        aria-describedby={note === undefined ? undefined : `${ids}${name}-note`}
        onChange={(event) => setAttach({ ...attach, [name]: event.target.checked })}
      />
      <span>
        {label}
        {note !== undefined && (
          <span id={`${ids}${name}-note`} className="dialog-note export-note">
            {note}
          </span>
        )}
      </span>
    </label>
  );

  return (
    <Dialog
      title={t('report.title')}
      kind="asks"
      asking={whatRef}
      testId="report-dialog"
      className="report-dialog"
      width={large ? 'full' : 'wide'}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !large) return;
        event.preventDefault();
        showSmall();
      }}
      cancel={done ? false : { testId: 'report-close' }}
      main={
        done
          ? { label: t('actions.close'), testId: 'report-close', onClick: onClose }
          : {
              label: t('report.continue'),
              testId: 'report-continue',
              disabled: sending,
              onClick: () => void send(),
            }
      }
      secondary={
        <>
          {done && (
            <button
              type="button"
              className="tool"
              data-testid="report-continue"
              onClick={() => void send()}
            >
              {t('report.continue')}
            </button>
          )}
          <button type="button" className="tool" data-testid="report-copy" onClick={copy}>
            {t('report.copy')}
          </button>
          <span role="status" className="dialog-note" data-testid="report-copied">
            {copied === null ? '' : t(copied === 'copied' ? 'report.copied' : 'report.copyFailed')}
          </span>
        </>
      }
    >
      {large && picture !== null && (
        <button
          type="button"
          className="report-picture large"
          data-testid="report-picture-large"
          aria-label={t('report.pictureBack')}
          autoFocus
          onClick={showSmall}
        >
          <img src={picture.url} alt="" />
        </button>
      )}
      <div className={bug ? 'report-columns' : undefined} hidden={large}>
        <div className="report-column">
          <fieldset className="report-kind">
            <legend className="visually-hidden">{t('report.kind')}</legend>
            {(['problem', 'idea'] as const).map((each) => (
              <label key={each} className="export-choice">
                <input
                  type="radio"
                  name={`${ids}kind`}
                  data-testid={`report-${each}`}
                  checked={kind === each}
                  onChange={() => setKind(each)}
                />
                <span>{t(each === 'problem' ? 'report.wrong' : 'report.idea')}</span>
              </label>
            ))}
          </fieldset>
          <label className="report-label" htmlFor={`${ids}what`}>
            {t(bug ? 'report.what' : 'report.ideaWhat')}
          </label>
          <textarea
            {...field('what')}
            ref={whatRef}
            rows={5}
            value={what}
            onChange={(event) => setWhat(event.target.value)}
          />
          <label className="report-label" htmlFor={`${ids}steps`}>
            {t(bug ? 'report.steps' : 'report.ideaSteps')}
          </label>
          <textarea
            {...field('steps')}
            rows={4}
            value={steps}
            onChange={(event) => setSteps(event.target.value)}
          />
          <p className="dialog-note">{t('report.public')}</p>
        </div>
        {bug && (
          <div className="report-column">
            <h3>{t('report.goesWith')}</h3>
            <dl className="report-facts" data-testid="report-facts">
              {(
                [
                  ['report.version', facts?.version],
                  ['report.system', facts?.system],
                  ['report.language', facts?.language],
                ] as const
              ).map(
                ([name, value]) =>
                  value !== null &&
                  value !== undefined && (
                    <div key={name}>
                      <dt>{t(name)}</dt>
                      <dd>{value}</dd>
                    </div>
                  ),
              )}
            </dl>
            <fieldset>
              <legend>{t('report.files')}</legend>
              {picture !== null && (
                <>
                  {choice('picture', t('report.picture'))}
                  <button
                    ref={pictureRef}
                    type="button"
                    className="report-picture"
                    data-testid="report-picture"
                    aria-label={t('report.pictureLarge')}
                    onClick={() => setLarge(true)}
                  >
                    <img
                      className="report-thumbnail"
                      data-testid="report-thumbnail"
                      src={picture.url}
                      alt=""
                    />
                  </button>
                </>
              )}
              {project !== null && choice('project', t('report.project'))}
              {choice('log', t('report.log'), t('report.logNote'))}
            </fieldset>
          </div>
        )}
      </div>
      <div ref={saidRef} role="status" data-testid="report-said">
        {said !== null && (
          <p className={said.tone === 'failed' ? 'report-failed' : 'report-done'}>
            {said.keys.map((key) => t(key, { reason: said.reason ?? '' })).join(' ')}
          </p>
        )}
      </div>
    </Dialog>
  );
}
