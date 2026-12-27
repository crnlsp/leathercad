import type { FirstPiece } from '@leathercad/platform';
import { FIRST_PIECE_STEPS } from '@leathercad/platform';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import {
  FIRST_PIECE,
  FIRST_PIECE_TEMPLATES,
  isFinished,
  type FirstPieceStep,
} from './firstPiece.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { projectNameOf } from './projectTabs.js';
import { BUILT_IN_TEMPLATES } from './templates.js';
import { Tooltip } from './Tooltip.js';

/** What the checklist's buttons do: the window's own commands, and the maker's answers. */
export interface FirstPieceActions {
  readonly start: (template: string) => void;
  readonly print: () => void;
  readonly measured: () => void;
  readonly guide: () => void;
  /** How the sample turned out: *It fits* goes on to keeping the pattern. */
  readonly sampled: (fits: boolean) => void;
  readonly keepPattern: () => void;
  readonly openPiece: () => void;
  readonly close: () => void;
}

export interface FirstPieceView {
  readonly at: FirstPiece;
  /** Whether a step about the piece can be done in the window as it is (`pieceAt`). */
  readonly where: 'here' | 'elsewhere' | 'none';
  readonly actions: FirstPieceActions;
}

/** The steps by the day they belong to: the second day is the reason to come back. */
const DAYS = [
  { id: 'first', steps: FIRST_PIECE.slice(0, 3) },
  { id: 'next', steps: FIRST_PIECE.slice(3) },
] as const;

/**
 * *Make your first piece* (9.42): five steps from a template to one of the
 * maker's own, the one they are at with what it needs. On the start screen,
 * and over the status bar's chip while a project is open. It blocks nothing,
 * and ✕ ends it for good.
 */
export function FirstPieceCard({ at, where, actions, wide }: FirstPieceView & { wide: boolean }) {
  const { t } = useI18n();
  const id = useId();
  const card = useRef<HTMLElement>(null);
  /** An answer takes its own button away: the card keeps the focus. */
  const answer = (act: () => void) => () => {
    card.current?.focus();
    act();
  };
  return (
    <section
      ref={card}
      tabIndex={-1}
      className={`first-piece${wide ? ' wide' : ''}`}
      aria-labelledby={id}
      data-testid="first-piece"
      data-done={at.done}
    >
      <div className="first-piece-head">
        <h2 id={id} className="first-piece-title">
          {t('firstPiece.title')}
        </h2>
        <span className="first-piece-progress" role="status" data-testid="first-piece-progress">
          {t('firstPiece.progress', { done: at.done, total: FIRST_PIECE_STEPS })}
        </span>
        <Tooltip text={t('firstPiece.closeTooltip')}>
          <button
            type="button"
            className="tool quiet icon-only"
            data-testid="first-piece-close"
            aria-label={t('firstPiece.close')}
            onClick={actions.close}
          >
            <Icon of="close" size={14} />
          </button>
        </Tooltip>
      </div>
      <div className="first-piece-days">
        {DAYS.map(({ id: day, steps }) => (
          <div key={day}>
            <h3 className="first-piece-day" id={`${id}-${day}`}>
              {t(`firstPiece.days.${day}`)}
            </h3>
            <ol className="first-piece-steps" aria-labelledby={`${id}-${day}`}>
              {steps.map((step) => {
                const index = FIRST_PIECE.indexOf(step);
                const state =
                  index < at.done ? 'done' : index === at.done ? 'current' : ('ahead' as const);
                return (
                  <li
                    key={step}
                    className={`first-piece-step ${state}`}
                    data-testid={`first-piece-${step}`}
                    data-state={state}
                    aria-current={state === 'current' ? 'step' : undefined}
                  >
                    {/* A number, not an empty box, which would look like one to tick. */}
                    <span className="first-piece-mark" aria-hidden="true">
                      {state === 'done' ? <Icon of="check" size={12} /> : index + 1}
                    </span>
                    <div className="first-piece-words">
                      <span className="first-piece-name">
                        {t(`firstPiece.steps.${step}`)}
                        {state === 'done' && (
                          <span className="visually-hidden"> {t('firstPiece.done')}</span>
                        )}
                      </span>
                      {state !== 'done' && (
                        <span className="first-piece-note">{t(`firstPiece.notes.${step}`)}</span>
                      )}
                      {state === 'current' && (
                        <StepActions
                          step={step}
                          at={at}
                          where={where}
                          actions={actions}
                          answer={answer}
                        />
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>
      {isFinished(at) && <p className="first-piece-note">{t('firstPiece.finished')}</p>}
    </section>
  );
}

/** What the step the maker is at needs: a way to do it, or a question about it. */
function StepActions({
  step,
  at,
  where,
  actions,
  answer,
}: FirstPieceView & {
  step: FirstPieceStep;
  answer: (act: () => void) => () => void;
}): ReactNode {
  const { t } = useI18n();
  const [off, setOff] = useState(false);
  const button = (id: string, label: string, act: () => void, primary = false) => (
    <button
      type="button"
      className={`tool${primary ? ' primary' : ''}`}
      data-testid={`first-piece-${id}`}
      onClick={act}
    >
      {label}
    </button>
  );

  if (step === 'pick') {
    return (
      <div className="first-piece-actions">
        {FIRST_PIECE_TEMPLATES.map((template) => {
          const built = BUILT_IN_TEMPLATES.find((each) => `builtin:${each.id}` === template);
          return built === undefined ? null : (
            <button
              key={template}
              type="button"
              className="tool"
              data-testid={`first-piece-start-${built.id}`}
              onClick={() => actions.start(template)}
            >
              {t(built.name)}
            </button>
          );
        })}
      </div>
    );
  }
  // Changing it is done on the board, not here.
  if (step === 'change' || where === 'none') return null;
  if (where === 'elsewhere') {
    return (
      <div className="first-piece-actions">
        {button(
          'open',
          t('firstPiece.open', { name: projectNameOf(at.path ?? '') }),
          actions.openPiece,
        )}
      </div>
    );
  }
  if (step === 'keep') {
    return (
      <div className="first-piece-actions">
        {button('save-template', t('menu.saveAsTemplate'), actions.keepPattern, true)}
      </div>
    );
  }
  if (step === 'sample') {
    return (
      <div className="first-piece-actions">
        {button(
          'fits',
          t('firstPiece.fits'),
          answer(() => actions.sampled(true)),
        )}
        {button(
          'off',
          t('firstPiece.off'),
          answer(() => actions.sampled(false)),
        )}
      </div>
    );
  }
  return (
    <>
      <div className="first-piece-actions">
        {button('print', t('firstPiece.print'), actions.print, true)}
      </div>
      <div className="first-piece-actions" role="group" aria-label={t('firstPiece.didMeasure')}>
        <span className="first-piece-question">{t('firstPiece.didMeasure')}</span>
        {button('yes', t('firstPiece.yes'), answer(actions.measured))}
        {button('no', t('firstPiece.no'), () => setOff(true))}
      </div>
      {off && (
        <div className="first-piece-off" role="alert" data-testid="first-piece-scaled">
          <p>{t('firstPiece.scaled')}</p>
          {button('guide', t('firstPiece.guide'), actions.guide)}
        </div>
      )}
    </>
  );
}

/**
 * The checklist while a project is open: a chip in the status bar that says
 * how far it has got, and opens it upwards. Never opens by itself, but for the
 * maker's own answer that something was off, or Help's.
 */
export function FirstPieceChip({
  open,
  onOpen,
  ...view
}: FirstPieceView & { open: boolean; onOpen: (open: boolean) => void }) {
  const { t } = useI18n();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const giveBack = useRef(false);

  useEffect(() => {
    if (!open) {
      if (giveBack.current) button.current?.focus();
      giveBack.current = false;
      return;
    }
    popover.current?.querySelector<HTMLElement>('.first-piece')?.focus();
    const away = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) onOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, onOpen]);

  /** A step that goes to a dialog or a project leaves the checklist behind. */
  const leaving =
    <A extends unknown[]>(act: (...args: A) => void) =>
    (...args: A): void => {
      onOpen(false);
      act(...args);
    };
  const { actions } = view;
  const progress = t('firstPiece.progress', { done: view.at.done, total: FIRST_PIECE_STEPS });

  return (
    <div className="menu-anchor first-piece-anchor" ref={root}>
      <button
        ref={button}
        type="button"
        className="chip first-piece-chip"
        data-testid="first-piece-chip"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpen(!open)}
      >
        {t('firstPiece.chip')} <span className="first-piece-count">{progress}</span>
      </button>
      {open && (
        <div
          ref={popover}
          id={id}
          className="popover end above first-piece-popover"
          role="dialog"
          aria-label={t('firstPiece.title')}
          data-testid="first-piece-popover"
          onKeyDown={(event) => {
            // Its keys are its own: a letter must not change the tool behind it.
            event.stopPropagation();
            if (event.key !== 'Escape') return;
            event.preventDefault();
            giveBack.current = true;
            onOpen(false);
          }}
          onBlur={(event) => {
            // To nothing is the window losing the keys, as to the PDF viewer: it waits.
            const to = event.relatedTarget as Node | null;
            if (to !== null && !root.current?.contains(to)) onOpen(false);
          }}
        >
          <FirstPieceCard
            {...view}
            wide={false}
            actions={{
              ...actions,
              start: leaving(actions.start),
              print: leaving(actions.print),
              keepPattern: leaving(actions.keepPattern),
              openPiece: leaving(actions.openPiece),
              close: leaving(actions.close),
              sampled: (fits) => {
                if (fits) onOpen(false);
                actions.sampled(fits);
              },
            }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The next day's question, over the piece's own board (9.42), as a file
 * changed outside asks there: the app opens on yesterday's project, not on the
 * start screen. Then, once the pattern is kept, where it is.
 */
export function FirstPieceLine({
  line,
  name,
  onSampled,
  onLater,
  onClose,
}: {
  line: 'ask' | 'finished';
  /** The project in front, as its tab says it. */
  name: string;
  onSampled: (fits: boolean) => void;
  onLater: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="outside-bar first-piece-line" role="status" data-testid="first-piece-line">
      <span className="outside-words">
        {line === 'ask' ? t('firstPiece.ask', { name }) : t('firstPiece.finished')}
      </span>
      {line === 'ask' ? (
        <>
          <button
            type="button"
            className="tool"
            data-testid="first-piece-line-fits"
            onClick={() => onSampled(true)}
          >
            {t('firstPiece.fits')}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="first-piece-line-off"
            onClick={() => onSampled(false)}
          >
            {t('firstPiece.off')}
          </button>
          <button
            type="button"
            className="tool quiet"
            data-testid="first-piece-line-later"
            onClick={onLater}
          >
            {t('firstPiece.later')}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="tool"
          data-testid="first-piece-line-close"
          onClick={onClose}
        >
          {t('actions.close')}
        </button>
      )}
    </div>
  );
}
