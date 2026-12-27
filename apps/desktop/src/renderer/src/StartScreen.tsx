import type { RecentFile } from '@leathercad/platform';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';

import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { KeyCap } from './keyCaps.js';
import { recentParts } from './menus.js';
import { startTemplates, templateName } from './startTemplates.js';
import type { TemplateChoice } from './TemplateDialog.js';
import { CARD_H, CARD_W } from './recentDrawing.js';
import { templatePreview } from './templatePreview.js';
import { Tooltip } from './Tooltip.js';
import { useCut } from './useCut.js';
import { useRecentDrawings } from './useRecentDrawings.js';

/** A list not read yet: one object, so the drawing is not begun again each render. */
const NONE: readonly RecentFile[] = [];

/**
 * What the window shows with every project closed (8.12): the app stays open,
 * as Notepad's does not but a maker's bench does, and offers the ways in.
 * Their own work leads (U.34): the recent projects, the Project menu's own
 * list, drawn, each with when it was saved; then a new project, blank and the
 * primary card, or a template drawn as the picker draws them (U.23). With no
 * recent projects the templates lead. The whole library and *Open…* stand
 * beside whichever leads. The tab strip stays above it, with the menu and *+*.
 */
export function StartScreen({
  recent,
  readRecent,
  templates,
  onRefresh,
  error,
  onNew,
  onUseTemplate,
  onNewFromTemplate,
  onOpen,
  onOpenRecent,
  onPin,
  onRemove,
  lead,
}: {
  /** The recent projects (8.7), most recent first; null until the list is here. */
  recent: readonly RecentFile[] | null;
  /** A listed project's bytes, to draw it (U.34). Never changes. */
  readRecent: (path: string) => Promise<Uint8Array | null>;
  /** The template library, read and loaded (8.14); empty until it has been. */
  templates: readonly TemplateChoice[];
  /** Asked for as the screen shows: saving, opening and templates change what it lists. */
  onRefresh: () => void;
  /** What went wrong opening a project from here, in words, or null. */
  error: string | null;
  onNew: () => void;
  /** A new project from the template on a card. */
  onUseTemplate: (id: string) => void;
  /** *New project from template* (8.12): the picker, for the whole library. */
  onNewFromTemplate: () => void;
  onOpen: () => void;
  onOpenRecent: (path: string) => void;
  /** Pins a project to the top of the list, or lets it go back among the rest (8.12). */
  onPin: (path: string, pinned: boolean) => void;
  /** Takes one project off the list: the file itself is left alone. */
  onRemove: (path: string) => void;
  /** Said before everything else: a new maker's first piece (9.42). */
  lead?: ReactNode;
}) {
  const { t, locale } = useI18n();
  useEffect(onRefresh, [onRefresh]);
  // Drawn once per reading of the library, not on every render: each is an evaluation.
  const cards = useMemo(
    () =>
      startTemplates(templates).map((choice) => ({
        id: choice.entry.id,
        name: templateName(choice.entry, t),
        preview: templatePreview(choice.project, CARD_W, CARD_H, 'shape'),
      })),
    [templates, t],
  );
  const dates = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }),
    [locale],
  );
  const drawings = useRecentDrawings(recent ?? NONE, readRecent);
  const history = recent !== null && recent.length > 0;

  // A card opened or removed, by its place: when it goes, the focus it held
  // goes to the one that takes its place, on the same control, and to the
  // first button once none is left. Only one that did go, and left nothing focused.
  const leaving = useRef<{ path: string; index: number; control: 'recent' | 'remove' } | null>(
    null,
  );
  useEffect(() => {
    const from = leaving.current;
    if (from === null || recent === null || recent.some(({ path }) => path === from.path)) return;
    leaving.current = null;
    if (document.activeElement !== document.body) return;
    const id =
      recent.length === 0
        ? 'start-template'
        : `start-${from.control}-${String(Math.min(from.index, recent.length - 1))}`;
    document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.focus();
  }, [recent]);

  /** The page's first line: its heading, and the ways in that are not a card. */
  const leading = (id: string, title: string) => (
    <>
      <div className="start-new-head">
        <h2 id={id} className="start-title">
          {title}
        </h2>
        <button
          type="button"
          className="tool start-action"
          data-testid="start-template"
          onClick={onNewFromTemplate}
        >
          <Icon of="from-template" />
          {templates.length === 0
            ? t('start.fromTemplate')
            : t('start.allTemplates', { count: templates.length })}
        </button>
        <button
          type="button"
          className="tool start-action"
          data-testid="start-open"
          onClick={onOpen}
        >
          <Icon of="open" />
          {t('start.open')}
          <KeyCap command="openProject" />
        </button>
      </div>
      <p className="start-lede">{t('start.lede')}</p>
      {error !== null && (
        <p className="start-error" role="alert" data-testid="file-error">
          {error}
        </p>
      )}
    </>
  );

  const newCards = (
    <ul className="start-cards" data-testid="start-new-cards">
      <li>
        <button
          type="button"
          className="start-card primary"
          data-testid="start-new"
          onClick={onNew}
        >
          <span className="start-card-picture" aria-hidden="true">
            <Icon of="new-project" size={32} />
          </span>
          <span className="start-card-name">
            {t('menu.new')}
            <KeyCap command="newProject" />
          </span>
        </button>
      </li>
      {cards.map((card) => (
        <li key={card.id}>
          <button
            type="button"
            className="start-card"
            data-testid={`start-card-${card.id}`}
            onClick={() => onUseTemplate(card.id)}
          >
            <span className="start-card-picture" aria-hidden="true">
              {card.preview !== null && (
                <img src={card.preview} alt="" width={CARD_W} height={CARD_H} />
              )}
            </span>
            <span className="start-card-name">{card.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  const recentCards = (files: readonly RecentFile[]) => (
    <ul className="start-cards" data-testid="start-recent-cards">
      {files.map((file, index) => {
        const { name } = recentParts(file.shown);
        return (
          <li
            key={file.path}
            className={file.pinned ? 'start-recent-row pinned' : 'start-recent-row'}
          >
            <RecentCard
              file={file}
              testId={`start-recent-${String(index)}`}
              drawing={drawings.get(file.path)}
              dates={dates}
              onOpen={() => {
                leaving.current = { path: file.path, index, control: 'recent' };
                onOpenRecent(file.path);
              }}
            />
            <span className="start-recent-actions">
              <Tooltip text={t(file.pinned ? 'start.unpinTooltip' : 'start.pinTooltip')}>
                <button
                  type="button"
                  className="tool quiet icon-only"
                  data-testid={`start-pin-${String(index)}`}
                  aria-label={t(file.pinned ? 'start.unpin' : 'start.pin', { name })}
                  aria-pressed={file.pinned}
                  onClick={() => onPin(file.path, !file.pinned)}
                >
                  <Icon of={file.pinned ? 'unpin' : 'pin'} size={14} />
                </button>
              </Tooltip>
              <Tooltip text={t('start.removeTooltip')}>
                <button
                  type="button"
                  className="tool quiet icon-only"
                  data-testid={`start-remove-${String(index)}`}
                  aria-label={t('start.remove', { name })}
                  onClick={() => {
                    leaving.current = { path: file.path, index, control: 'remove' };
                    onRemove(file.path);
                  }}
                >
                  <Icon of="close" size={14} />
                </button>
              </Tooltip>
            </span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <main
      className="start-screen"
      data-testid="start-screen"
      aria-labelledby={history ? 'start-recent-title' : 'start-title'}
    >
      {/* The project bar's, which this screen stands in for: the outline still starts with it. */}
      <h1 className="visually-hidden">LeatherCAD</h1>
      {recent !== null && history && (
        <div className="start-column">
          {lead}
          {leading('start-recent-title', t('menu.recent'))}
          {recentCards(recent)}
          <section className="start-section" aria-labelledby="start-title">
            <h2 id="start-title" className="start-title">
              {t('start.title')}
            </h2>
            {newCards}
          </section>
        </div>
      )}
      {recent !== null && !history && (
        <div className="start-column">
          {lead}
          {leading('start-title', t('start.title'))}
          {newCards}
          <section className="start-section" aria-labelledby="start-recent-title">
            <h3 id="start-recent-title" className="start-heading">
              {t('menu.recent')}
            </h3>
            <p className="start-empty">{t('menu.recentEmpty')}</p>
          </section>
        </div>
      )}
    </main>
  );
}

/**
 * A recent project's card: its picture, name, folder and date. A name or a
 * folder too long for it is cut, and then the whole path is its tooltip.
 */
function RecentCard({
  file,
  testId,
  drawing,
  dates,
  onOpen,
}: {
  file: RecentFile;
  testId: string;
  /** Null where it cannot be drawn, undefined until it has been. */
  drawing: string | null | undefined;
  dates: Intl.DateTimeFormat;
  onOpen: () => void;
}) {
  const { name, folder } = recentParts(file.shown);
  const [cut, watch] = useCut();
  return (
    <Tooltip text={cut ? file.shown : null}>
      <button
        ref={watch}
        type="button"
        className="start-card"
        data-testid={testId}
        onClick={onOpen}
      >
        <span className="start-card-picture" aria-hidden="true">
          {typeof drawing === 'string' ? (
            <img src={drawing} alt="" width={CARD_W} height={CARD_H} />
          ) : (
            drawing === null && <Icon of="open" size={32} />
          )}
        </span>
        <span className="start-recent-name" data-cuts>
          {file.pinned && <Icon of="pin" size={12} />}
          {name}
        </span>
        {/* Cut at its start: the end tells two of a name apart. */}
        <span className="start-recent-folder" data-cuts>
          <bdi>{folder}</bdi>
        </span>
        {file.modified !== null && (
          <time className="start-recent-date" dateTime={new Date(file.modified).toISOString()}>
            {dates.format(file.modified)}
          </time>
        )}
      </button>
    </Tooltip>
  );
}
