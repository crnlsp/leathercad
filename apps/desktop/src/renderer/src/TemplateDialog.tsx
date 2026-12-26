import type { Project } from '@leathercad/domain';
import type { MigrationNote } from '@leathercad/persist';
import type { TemplateEntry, TemplateShow, TemplateSort } from '@leathercad/platform';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { bare, toolSize, typed, written } from '../../shared/lengths.js';
import type { MessageKey } from '../../shared/i18n.js';
import { REFUSAL } from '../../shared/refusals.js';
import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import type { IconName } from './icons/names.js';
import { MenuButton } from './Menu.js';
import type { MenuEntry } from './menus.js';
import { refusalOf } from './platformBridge.js';
import { overallOf, piecesOf, templatePreview } from './templatePreview.js';
import { BUILT_IN_TEMPLATES } from './templates.js';
import { Tooltip } from './Tooltip.js';

/** A template, as the picker shows it: what the main process listed, and the project it holds. */
export interface TemplateChoice {
  readonly entry: TemplateEntry;
  /** Null when its file did not load: it is still listed, with no picture. */
  readonly project: Project | null;
  /** What loading it had to choose, told once its pieces are inserted (9.1a). */
  readonly notes: readonly MigrationNote[];
}

/** What managing a template asks of the app; each resolves once it is done, and rejects when it was not. */
export interface TemplateActions {
  readonly use: (id: string) => void;
  /** The renamed template's id — a name is its id — or the words of why not. */
  readonly rename: (
    id: string,
    name: string,
  ) => Promise<{ readonly renamed: string } | { readonly problem: string }>;
  /** The copy's id, or null when none was made. */
  readonly duplicate: (id: string, name: string) => Promise<string | null>;
  readonly describe: (id: string, description: string, tags: readonly string[]) => Promise<void>;
  readonly pin: (id: string, pinned: boolean) => Promise<void>;
  readonly edit: (id: string) => void;
  readonly exportTo: (id: string) => Promise<void>;
  readonly show: (id: string) => void;
  /** Removes it for good: only once the moment to undo it has passed. */
  readonly remove: (id: string) => Promise<void>;
  /**
   * A project chosen from disk, read and checked, as one of the maker's: its
   * id, the words of why it was refused, or null when the maker cancelled.
   */
  readonly importFile: () => Promise<
    { readonly imported: string } | { readonly problem: string } | null
  >;
}

/** Each order's words, in the order the Sort menu lists them. */
const SORT_WORDS = {
  name: 'templates.sort.name',
  'name-desc': 'templates.sort.nameDesc',
  recent: 'templates.sort.recent',
  newest: 'templates.sort.newest',
  oldest: 'templates.sort.oldest',
} as const satisfies Record<TemplateSort, MessageKey>;

/** How long a removed template can be brought back, before its file goes. */
const UNDO_MS = 6000;

/** The maker's words about a template, as they type them: kept when they say so. */
interface Words {
  readonly description: string;
  readonly tags: string;
}

/** One row of the list, with what the picker reads about it. */
interface Row extends TemplateChoice {
  readonly name: string;
  readonly note: string;
  readonly words: string;
}

/** When the maker last changed one of theirs; a built-in template has no date. */
const modified = (row: Row): number | null => row.entry.changed ?? row.entry.created;

/** Later first, and anything with no date after everything with one. */
const latest = (a: number | null, b: number | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : b - a;

/** Earlier first, and anything with no date still last. */
const earliest = (a: number | null, b: number | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b;

/**
 * *New project from template…* (8.14), a browser for a library that grows:
 * a list to search, filter and sort on the left, and the chosen template on
 * the right — drawn large, with what it is, what it cuts and when it was
 * saved, and what can be done to it.
 *
 * Typing goes to the search at once, which reads names, descriptions and
 * tags; *Show* narrows the list, *Sort* orders it, and the picker
 * opens again as it was left. The pinned come first, in a fold of their
 * own that can be closed, in the same order as the rest. A removed template is gone at
 * once and can be brought back for a few seconds, rather than asked about.
 *
 * A listbox: the arrows choose, Enter uses, Delete removes one of the
 * maker's, Escape closes.
 */
export function TemplateDialog({
  templates,
  sort,
  show,
  onOrder,
  pinnedFolded,
  onFoldPinned,
  actions,
  insert,
  onClose,
}: {
  templates: readonly TemplateChoice[];
  sort: TemplateSort;
  show: TemplateShow;
  /** The order and filter changed: kept for the next time the picker opens. */
  onOrder: (sort: TemplateSort, show: TemplateShow) => void;
  /** Whether the pinned are folded away: kept for the next time too. */
  pinnedFolded: boolean;
  onFoldPinned: (folded: boolean) => void;
  actions: TemplateActions;
  /**
   * *Insert pieces from template…* (9.7): the picker chooses pieces of a
   * template to insert into the open project, rather than a project to start.
   */
  insert?: ((id: string, partIds: readonly string[]) => void) | undefined;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [removed, setRemoved] = useState<{ id: string; name: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // A removal still waiting goes through when the picker closes.
  const pending = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current);
      if (pending.current !== null) actions.remove(pending.current).catch(() => undefined);
    };
    // Once, on open and close: the removal waiting then is the one to carry out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dates = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [i18n.locale],
  );

  const rows = useMemo((): Row[] => {
    return templates
      .filter((choice) => choice.entry.id !== removed?.id)
      .map((choice) => {
        const built = BUILT_IN_TEMPLATES.find((each) => `builtin:${each.id}` === choice.entry.id);
        const name = built === undefined ? choice.entry.name : t(built.name);
        const note =
          built === undefined
            ? choice.entry.description
            : t(built.description, {
                side: typed(100),
                lug: toolSize(typed(20)),
                buckle: toolSize(typed(16)),
                beltSize: typed(950),
                beltWidth: typed(38),
                beltTip: typed(150),
                bladeLength: typed(100),
                bladeWidth: typed(25),
                bladeSpine: typed(4),
                sheathBelt: typed(40),
                bagWidth: typed(230),
                bagHeight: typed(160),
                bagDepth: typed(58),
              });
        const words = [name, note, ...choice.entry.tags].join(' ').toLowerCase();
        return { ...choice, name, note, words };
      });
  }, [templates, removed, t]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const kept = rows.filter(
      (row) => (show === 'all' || row.entry.kind === show) && (q === '' || row.words.includes(q)),
    );
    const by: Record<TemplateSort, (a: Row, b: Row) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      'name-desc': (a, b) => b.name.localeCompare(a.name),
      // Never used, or built in with no date: after the rest, either way, by name.
      recent: (a, b) => latest(a.entry.usedAt, b.entry.usedAt) || a.name.localeCompare(b.name),
      newest: (a, b) => latest(modified(a), modified(b)) || a.name.localeCompare(b.name),
      oldest: (a, b) => earliest(modified(a), modified(b)) || a.name.localeCompare(b.name),
    };
    return kept.sort(by[sort]);
  }, [rows, show, query, sort]);

  // The pinned first, in their fold, then the rest: the one order chosen runs
  // through both, searched or not. Folded, the arrows pass the pinned by; but a
  // search looks in the fold too, or what it found would be nowhere to be seen.
  const pinned = useMemo(() => shown.filter((row) => row.entry.pinned), [shown]);
  const others = useMemo(() => shown.filter((row) => !row.entry.pinned), [shown]);
  const searching = query.trim() !== '';
  const folded = pinnedFolded && !searching;
  const ordered = folded ? others : [...pinned, ...others];

  const [picked, setPicked] = useState<string | null>(null);
  const chosen = ordered.find((row) => row.entry.id === picked) ?? ordered[0] ?? null;
  const at = chosen === null ? -1 : ordered.indexOf(chosen);
  const pick = (id: string): void => {
    setPicked(id);
    requestAnimationFrame(() =>
      list.current
        ?.querySelector<HTMLElement>(`[data-template="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'nearest' }),
    );
  };
  const choose = (index: number): void => {
    const row = ordered[(index + ordered.length) % ordered.length];
    if (row !== undefined) pick(row.entry.id);
  };

  /** A change that was not made is said where a refused import is. */
  const failed = (error: unknown): void => {
    const reason = refusalOf(error);
    setImportProblem(
      reason === REFUSAL.notShown ? t('templates.notShown') : t('templates.unkept', { reason }),
    );
  };
  // An import is chosen once it is listed, in view whatever the list showed;
  // a refused one says why, here, until the next try (X29).
  const [importProblem, setImportProblem] = useState<string | null>(null);
  const importFile = (): void => {
    setImportProblem(null);
    void actions.importFile().then((outcome) => {
      if (outcome === null) return;
      if ('problem' in outcome) {
        setImportProblem(outcome.problem);
        return;
      }
      if (pinnedFolded) onFoldPinned(false);
      reveal(outcome.imported);
    });
  };
  /** Chooses one of the maker's just made, in view whatever the list showed. */
  const reveal = (id: string): void => {
    setQuery('');
    if (show === 'builtin') onOrder(sort, 'all');
    pick(id);
  };
  const detail = useRef<HTMLDivElement>(null);
  const duplicate = (row: Row): void => {
    actions
      .duplicate(row.entry.id, t('templates.copyName', { name: row.name }))
      .then((id) => {
        if (id === null) return;
        arriving.current = id;
        reveal(id);
      })
      .catch(failed);
  };
  // The button pressed went with the details it was in: on to the copy's, once
  // they are drawn.
  const arriving = useRef<string | null>(null);
  const chosenId = chosen?.entry.id;
  useEffect(() => {
    if (arriving.current === null || arriving.current !== chosenId) return;
    arriving.current = null;
    detail.current?.querySelector<HTMLElement>('.template-detail-body')?.focus();
  }, [chosenId]);

  // Words begun about a template and not yet kept, so that a look at another
  // one does not lose them. They last as long as the picker.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Words>>(new Map());
  const draft = (id: string, words: Words | null): void =>
    setDrafts((all) => {
      const next = new Map(all);
      if (words === null) next.delete(id);
      else next.set(id, words);
      return next;
    });
  // Sort and Show earn their weight once the maker has templates of their
  // own; until then they are quiet (X11).
  const ownCount = rows.filter((row) => row.entry.kind === 'mine').length;

  // The chosen template's pieces left out of an insert, forgotten as another is chosen.
  const [skipped, setSkipped] = useState<{ id: string; parts: ReadonlySet<string> } | null>(null);
  const kept = (row: Row): readonly string[] =>
    (row.project?.parts ?? [])
      .map((part) => part.id)
      .filter((id) => skipped?.id !== row.entry.id || !skipped.parts.has(id));
  const toggle = (row: Row, partId: string): void => {
    const parts = new Set(skipped?.id === row.entry.id ? skipped.parts : []);
    if (!parts.delete(partId)) parts.add(partId);
    setSkipped({ id: row.entry.id, parts });
  };
  const insertCount = chosen === null ? 0 : kept(chosen).length;
  const take = (row: Row): void => {
    if (insert === undefined) actions.use(row.entry.id);
    else if (kept(row).length > 0) insert(row.entry.id, kept(row));
  };

  const order = (nextSort: TemplateSort, nextShow: TemplateShow): void =>
    onOrder(nextSort, nextShow);

  const remove = (row: Row): void => {
    // The one before, if any, goes now: one undo at a time.
    window.clearTimeout(timer.current);
    if (pending.current !== null) actions.remove(pending.current).catch(failed);
    pending.current = row.entry.id;
    setRemoved({ id: row.entry.id, name: row.name });
    timer.current = window.setTimeout(() => {
      if (pending.current !== null) actions.remove(pending.current).catch(failed);
      pending.current = null;
      setRemoved(null);
    }, UNDO_MS);
  };
  const undo = (): void => {
    window.clearTimeout(timer.current);
    pending.current = null;
    setRemoved(null);
    toList();
  };
  /** The focus to the list, where a button that had it goes with what it did. */
  const toList = (): void =>
    list.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });

  const option = (row: Row) => {
    const selected = row === chosen;
    const preview = row.project === null ? null : templatePreview(row.project, 64, 42, 'shape');
    return (
      <div
        key={row.entry.id}
        className="template-choice"
        data-selected={selected}
        onClick={() => setPicked(row.entry.id)}
        onDoubleClick={() => take(row)}
      >
        <div
          role="option"
          id={`template-option-${String(ordered.indexOf(row))}`}
          aria-selected={selected}
          tabIndex={-1}
          className="template-option"
          data-template={row.entry.id}
          data-testid={`template-${row.entry.id}`}
        >
          <span className="template-preview small" aria-hidden="true">
            {preview !== null && <img src={preview} alt="" width={64} height={42} />}
          </span>
          <span className="template-text">
            <span className="template-name">
              <Marked text={row.name} query={query} />
            </span>
            <span className="template-meta">
              {row.entry.kind === 'builtin'
                ? t('templates.builtInBadge')
                : t('templates.changedOn', {
                    date: dates.format(row.entry.changed ?? row.entry.created ?? 0),
                  })}
            </span>
          </span>
        </div>
        {/* The pointer's shortcut, as on the start screen. The keyboard pins
            from the details' row of actions, so an option holds no control. */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className={`tool quiet icon-only template-row-pin${row.entry.pinned ? ' active' : ''}`}
          data-testid={`template-row-pin-${row.entry.id}`}
          onClick={(event) => {
            event.stopPropagation();
            actions.pin(row.entry.id, !row.entry.pinned).catch(failed);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Icon of="pin" size={14} />
        </button>
      </div>
    );
  };

  return (
    <Dialog
      title={t(insert === undefined ? 'templates.title' : 'templates.insertTitle')}
      kind="asks"
      asking={search}
      width="full"
      testId="template-dialog"
      className="template-dialog"
      onClose={onClose}
      onKeyDown={(event) => {
        // A menu open over the picker — Sort — has its own keys.
        if (event.defaultPrevented) return;
        const typing =
          event.target instanceof HTMLInputElement && event.target !== search.current
            ? true
            : event.target instanceof HTMLTextAreaElement;
        const reading =
          event.target instanceof Element && event.target.closest('.template-detail-body') !== null;
        if (event.key === 'Escape' || typing || reading) return;
        else if (event.key === 'ArrowDown') choose(at + 1);
        else if (event.key === 'ArrowUp') choose(at - 1);
        else if (
          event.key === 'Enter' &&
          chosen !== null &&
          !(event.target instanceof HTMLButtonElement)
        ) {
          take(chosen);
        } else if (
          event.key === 'Delete' &&
          event.target !== search.current &&
          chosen?.entry.kind === 'mine'
        ) {
          remove(chosen);
        } else return;
        event.preventDefault();
      }}
      cancel={{ testId: 'template-close' }}
      main={{
        label:
          insert === undefined ? t('templates.use') : t('templates.insert', { count: insertCount }),
        testId: 'template-use',
        disabled: chosen === null || (insert !== undefined && insertCount === 0),
        onClick: () => (chosen === null ? undefined : take(chosen)),
      }}
      secondary={
        <>
          <Tooltip text={t('templates.importTooltip')}>
            <button
              type="button"
              className="tool"
              data-testid="template-import"
              onClick={importFile}
            >
              {t('templates.import')}
            </button>
          </Tooltip>
          {removed !== null ? (
            <span className="template-removed" role="status" data-testid="template-removed">
              {t('templates.removed', { name: removed.name })}
              <button type="button" className="tool" data-testid="template-undo" onClick={undo}>
                {t('templates.undo')}
              </button>
            </span>
          ) : (
            <span className="template-count" aria-live="polite">
              {show === 'all' && query.trim() === ''
                ? t('templates.countAll', { count: rows.length })
                : t('templates.count', {
                    shown: shown.length,
                    total: rows.length,
                  })}
            </span>
          )}
        </>
      }
    >
      {importProblem !== null && (
        <p className="status-error" role="alert" data-testid="template-import-problem">
          {importProblem}
        </p>
      )}

      <div className={ownCount === 0 ? 'template-bar quiet' : 'template-bar'}>
        <div className="segmented template-show" role="group" aria-label={t('templates.showLabel')}>
          {(['all', 'builtin', 'mine'] as const).map((each) => (
            <button
              key={each}
              type="button"
              className={show === each ? 'segment active' : 'segment'}
              data-testid={`template-show-${each}`}
              aria-pressed={show === each}
              onClick={() => order(sort, each)}
            >
              {t(`templates.show.${each}`)}
            </button>
          ))}
        </div>
        <MenuButton
          label={t('templates.sortChosen', { sort: t(SORT_WORDS[sort]) })}
          tooltip={t('templates.sortLabel')}
          testId="template-sort"
          className={ownCount === 0 ? 'tool quiet template-filter' : 'tool template-filter'}
          align="end"
          entries={(Object.keys(SORT_WORDS) as TemplateSort[]).map((each): MenuEntry => ({
            kind: 'item',
            id: `template-sort-${each}`,
            label: t(SORT_WORDS[each]),
            ...(each === sort ? { icon: 'check' as const } : {}),
            onChoose: () => order(each, show),
          }))}
        >
          <span className="template-filter-label">
            {t('templates.sortChosen').split('{{sort}}')[0]}
          </span>
          <span className="template-filter-value">{t(SORT_WORDS[sort])}</span>
          <span className="template-filter-label">
            {t('templates.sortChosen').split('{{sort}}')[1]}
          </span>
          <Icon of="chevron-down" size={12} />
        </MenuButton>
      </div>

      <div className="template-body">
        {/* The search heads the list it narrows, as wide as it is. */}
        <div className="template-browse">
          <label className="template-search">
            <Icon of="search" size={14} />
            <input
              ref={search}
              id="template-search"
              type="search"
              data-testid="template-search"
              placeholder={t('templates.search')}
              aria-label={t('templates.searchLabel')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {/* The fold's toggle heads the scroll, outside the listbox, which holds only options. */}
          <div ref={list} className="template-lists">
            {/* Opened by a search: a heading then, as the fold itself has not changed. */}
            {pinned.length > 0 && pinnedFolded && searching && (
              <h3 className="template-heading" aria-hidden="true">
                {t('templates.group.pinned')}
              </h3>
            )}
            {pinned.length > 0 && !(pinnedFolded && searching) && (
              <button
                type="button"
                className="template-fold"
                data-testid="template-fold-pinned"
                aria-expanded={!pinnedFolded}
                aria-controls="template-pinned"
                aria-label={t(
                  pinnedFolded ? 'templates.group.unfoldPinned' : 'templates.group.foldPinned',
                )}
                onClick={() => onFoldPinned(!pinnedFolded)}
              >
                <Icon of={pinnedFolded ? 'chevron-right' : 'chevron-down'} size={12} />
                <Icon of="pin" size={12} />
                {t('templates.group.pinned')}
                <span className="template-fold-count">{pinned.length}</span>
              </button>
            )}
            <div
              className="template-listbox"
              // With nothing to choose it is not a list of options (A10).
              role={shown.length === 0 ? 'group' : 'listbox'}
              tabIndex={shown.length === 0 ? -1 : 0}
              aria-label={t(insert === undefined ? 'templates.title' : 'templates.insertTitle')}
              aria-activedescendant={chosen === null ? undefined : `template-option-${String(at)}`}
              data-testid="template-list"
            >
              {shown.length === 0 ? (
                <div className="template-empty">
                  {query.trim() !== '' ? (
                    <>
                      {t('templates.noMatch', { query: query.trim() })}
                      <button type="button" className="tool" onClick={() => setQuery('')}>
                        {t('templates.clearSearch')}
                      </button>
                    </>
                  ) : (
                    t('templates.mineEmpty')
                  )}
                </div>
              ) : (
                <>
                  {pinned.length > 0 && !folded && (
                    <div
                      id="template-pinned"
                      role="group"
                      aria-label={t('templates.group.pinned')}
                      className="template-group pinned"
                    >
                      {pinned.map(option)}
                    </div>
                  )}
                  {others.length > 0 && (
                    <div
                      role="group"
                      aria-label={pinned.length > 0 ? t('templates.group.others') : undefined}
                      className="template-group"
                    >
                      {pinned.length > 0 && (
                        <h3 className="template-heading" aria-hidden="true">
                          {t('templates.group.others')}
                        </h3>
                      )}
                      {others.map(option)}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        <div ref={detail} className="template-detail" data-testid="template-detail">
          {chosen === null ? (
            <p className="template-note">{t('templates.nothingChosen')}</p>
          ) : (
            <Detail
              key={chosen.entry.id}
              row={chosen}
              dates={dates}
              actions={actions}
              onRemove={(row) => {
                remove(row);
                toList();
              }}
              // Renamed, it has a new id: still the one chosen, not the first
              // row, and with the words begun about it.
              onRenamed={(id) => {
                setPicked(id);
                draft(id, drafts.get(chosen.entry.id) ?? null);
              }}
              onDuplicate={duplicate}
              onFailed={failed}
              words={drafts.get(chosen.entry.id) ?? null}
              onWords={(words) => draft(chosen.entry.id, words)}
              pieces={
                insert === undefined
                  ? undefined
                  : { kept: kept(chosen), toggle: (partId) => toggle(chosen, partId) }
              }
            />
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** A name with what was searched for marked, so the eye finds why it matched. */
function Marked({ text, query }: { text: string; query: string }): ReactNode {
  const q = query.trim();
  const at = q === '' ? -1 : text.toLowerCase().indexOf(q.toLowerCase());
  if (at === -1) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  );
}

/**
 * The chosen template, large: its drawing, its facts, and what can be done to
 * it. The maker's own can be renamed, described, tagged, duplicated, edited,
 * exported, shown in the file manager and removed; a built-in one only pinned,
 * exported, and duplicated to become the maker's.
 */
function Detail({
  row,
  dates,
  actions,
  onRemove,
  onRenamed,
  onDuplicate,
  onFailed,
  words,
  onWords,
  pieces,
}: {
  row: Row;
  dates: Intl.DateTimeFormat;
  actions: TemplateActions;
  onRemove: (row: Row) => void;
  onRenamed: (id: string) => void;
  onDuplicate: (row: Row) => void;
  /** A change was not made: said above the list. */
  onFailed: (error: unknown) => void;
  /** The words being typed about it, its form open; null while it is shut. */
  words: Words | null;
  onWords: (words: Words | null) => void;
  /** Inserting (9.7): the pieces to insert, chosen here. */
  pieces?:
    { readonly kept: readonly string[]; readonly toggle: (partId: string) => void } | undefined;
}) {
  const { t, units } = useI18n();
  const mine = row.entry.kind === 'mine';
  const id = row.entry.id;
  const preview = useMemo(
    () =>
      row.project === null
        ? null
        : templatePreview(row.project, 360, 200, { dimensionsIn: units.length }),
    [row.project, units.length],
  );
  const overall = row.project === null ? null : overallOf(row.project);
  // One date for the maker's own: when it last changed, or was saved if it never has.
  const modified = mine ? (row.entry.changed ?? row.entry.created) : null;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(row.name);
  const [problem, setProblem] = useState<string | null>(null);

  // The maker's words about it, read until *Edit details…* opens them as a
  // form: kept only when they say so, put back as kept on *Cancel*. The picker
  // holds them (`words`), so they are here again after a look at another.
  const editing = words !== null;
  const saved: Words = { description: row.entry.description, tags: row.entry.tags.join(', ') };
  const { description, tags } = words ?? saved;
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const edit = (): void => {
    onWords(saved);
    // Asked for here, and not as the field appears: the arrows passing a
    // template with words begun stay with the list.
    requestAnimationFrame(() => descriptionField.current?.focus());
  };
  const tagList = (text: string): string[] =>
    text
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag !== '');
  const edited =
    description.trim() !== row.entry.description ||
    tagList(tags).join(',') !== row.entry.tags.join(',');
  const [saving, setSaving] = useState(false);
  const keepWords = (): void => {
    setSaving(true);
    void actions
      .describe(id, description, tagList(tags))
      .then(() => onWords(null))
      .catch(onFailed)
      .finally(() => setSaving(false));
  };
  const discardWords = (): void => onWords(null);

  // One action to hand beside the name — the maker's own are edited, a
  // built-in one is made theirs first — and the rest as a row of icons under
  // it, all out of the scroll so none is ever below the fold (8.14).
  const iconAction = (
    testId: string,
    label: string,
    icon: IconName,
    onClick: () => void,
    extra: { className?: string | undefined; pressed?: boolean; words?: boolean } = {},
  ) => {
    // With its words on it, the button needs neither a tooltip nor a label.
    const button = (
      <button
        key={testId}
        type="button"
        className={`tool quiet${extra.words === true ? '' : ' icon-only'}${extra.className === undefined ? '' : ` ${extra.className}`}`}
        data-testid={testId}
        {...(extra.words === true ? {} : { 'aria-label': label })}
        {...(extra.pressed === undefined ? {} : { 'aria-pressed': extra.pressed })}
        onClick={onClick}
      >
        <Icon of={icon} size={extra.words === true ? 14 : 16} />
        {extra.words === true && label}
      </button>
    );
    return extra.words === true ? (
      button
    ) : (
      <Tooltip key={testId} text={label}>
        {button}
      </Tooltip>
    );
  };

  return (
    <>
      <div className="template-detail-head">
        <div className="template-detail-title">
          {renaming ? (
            <form
              className="template-rename"
              onSubmit={(event) => {
                event.preventDefault();
                actions
                  .rename(id, name)
                  .then((outcome) => {
                    if ('problem' in outcome) setProblem(outcome.problem);
                    else {
                      setRenaming(false);
                      onRenamed(outcome.renamed);
                    }
                  })
                  .catch(onFailed);
              }}
            >
              <input
                id="template-rename"
                data-testid="template-rename-field"
                aria-label={t('templates.renameLabel')}
                value={name}
                autoFocus
                // Chosen whole, as where a name is first given.
                onFocus={(event) => event.target.select()}
                onChange={(event) => {
                  setName(event.target.value);
                  setProblem(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    setRenaming(false);
                    setName(row.name);
                  }
                }}
              />
              {problem !== null && (
                <p className="status-error" role="alert" data-testid="template-problem">
                  {problem}
                </p>
              )}
            </form>
          ) : (
            <div className="template-title">
              <span className="template-name large">{row.name}</span>
              {!mine && <span className="template-badge">{t('templates.builtInBadge')}</span>}
            </div>
          )}
          {mine ? (
            <Tooltip text={t('templates.editTooltip')}>
              <button
                type="button"
                className="tool"
                data-testid="template-edit"
                onClick={() => actions.edit(id)}
              >
                {t('templates.edit')}
              </button>
            </Tooltip>
          ) : (
            <button
              type="button"
              className="tool"
              data-testid="template-duplicate"
              onClick={() => onDuplicate(row)}
            >
              <Icon of="duplicate" size={14} />
              {t('templates.duplicateMine')}
            </button>
          )}
        </div>
        <div
          className="template-actions"
          role="group"
          aria-label={t('templates.actionsFor', { name: row.name })}
        >
          {iconAction(
            'template-pin',
            t(row.entry.pinned ? 'templates.unpin' : 'templates.pin'),
            'pin',
            () => void actions.pin(id, !row.entry.pinned).catch(onFailed),
            {
              className: row.entry.pinned ? 'active' : undefined,
              pressed: row.entry.pinned,
              words: true,
            },
          )}
          {mine &&
            iconAction('template-rename', t('templates.rename'), 'rename', () => setRenaming(true))}
          {mine &&
            iconAction('template-duplicate', t('templates.duplicate'), 'duplicate', () =>
              onDuplicate(row),
            )}
          {iconAction(
            'template-export',
            t('templates.export'),
            'export',
            () => void actions.exportTo(id),
            { words: true },
          )}
          {mine &&
            iconAction('template-show', t('templates.showInFolder'), 'open', () =>
              actions.show(id),
            )}
          {mine && (
            <>
              <span className="template-actions-gap" aria-hidden="true" />
              {iconAction('template-delete', t('templates.delete'), 'delete', () => onRemove(row), {
                className: 'danger',
              })}
            </>
          )}
        </div>
      </div>

      <div className="template-detail-body" role="region" aria-label={row.name} tabIndex={0}>
        {pieces !== undefined && row.project !== null && (
          <fieldset className="template-pieces" data-testid="template-pieces">
            <legend className="template-heading">{t('templates.piecesToInsert')}</legend>
            {row.project.parts.map((part) => (
              <label key={part.id} className="template-piece">
                <input
                  type="checkbox"
                  data-testid={`template-piece-${part.id}`}
                  checked={pieces.kept.includes(part.id)}
                  onChange={() => pieces.toggle(part.id)}
                />
                {part.name}
              </label>
            ))}
          </fieldset>
        )}
        {/* Its words are edited beside its picture, never scrolling it away (X31). */}
        <div className={mine && editing ? 'template-sight editing' : 'template-sight'}>
          <span className="template-preview large" aria-hidden="true">
            {preview !== null && <img src={preview} alt="" width={360} height={200} />}
          </span>
          {mine && editing && (
            <form
              className="template-words"
              aria-labelledby="template-words-title"
              onSubmit={(event) => {
                event.preventDefault();
                if (edited && !saving) keepWords();
              }}
              onKeyDown={(event) => {
                // Escape leaves the form, not the picker.
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  discardWords();
                }
              }}
            >
              <h3 id="template-words-title" className="template-heading">
                {t('templates.wordsTitle')}
              </h3>
              <label className="template-field">
                <span className="template-field-label">{t('templates.description')}</span>
                <textarea
                  ref={descriptionField}
                  id="template-description"
                  data-testid="template-description"
                  rows={2}
                  placeholder={t('templates.descriptionPlaceholder')}
                  value={description}
                  onChange={(event) => onWords({ description: event.target.value, tags })}
                />
              </label>
              <label className="template-field">
                <span className="template-field-label">{t('templates.tags')}</span>
                <input
                  id="template-tags"
                  data-testid="template-tags"
                  placeholder={t('templates.tagsPlaceholder')}
                  value={tags}
                  onChange={(event) => onWords({ description, tags: event.target.value })}
                />
              </label>
              <div className="template-words-actions">
                <button
                  type="button"
                  className="tool"
                  data-testid="template-words-discard"
                  onClick={discardWords}
                >
                  {t('actions.cancel')}
                </button>
                <button
                  type="submit"
                  className="tool primary"
                  data-testid="template-words-save"
                  disabled={!edited || saving}
                >
                  {t('templates.saveWords')}
                </button>
              </div>
            </form>
          )}
        </div>
        {mine
          ? !editing && (
              <>
                {row.entry.description !== '' && (
                  <p className="template-note">{row.entry.description}</p>
                )}
                {row.entry.tags.length > 0 && (
                  <ul className="template-tags" aria-label={t('templates.tags')}>
                    {row.entry.tags.map((tag) => (
                      <li key={tag} className="template-tag">
                        {tag}
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className="tool quiet template-edit-details"
                  data-testid="template-edit-details"
                  onClick={edit}
                >
                  <Icon of="rename" size={14} />
                  {t('templates.editDetails')}
                </button>
              </>
            )
          : row.note !== '' && <p className="template-note">{row.note}</p>}
        <dl className="template-facts">
          {row.project !== null && (
            <>
              <dt>{t('templates.fact.pieces')}</dt>
              <dd>{piecesOf(row.project)}</dd>
            </>
          )}
          {overall !== null && (
            <>
              <dt>{t('templates.fact.layout')}</dt>
              <dd>
                {t('templates.overallSize', {
                  width: bare(written(Math.round(overall.width), 0)),
                  height: written(Math.round(overall.height), 0),
                })}
              </dd>
            </>
          )}
          {modified !== null && (
            <>
              <dt>{t('templates.fact.changed')}</dt>
              <dd>{dates.format(modified)}</dd>
            </>
          )}
        </dl>
        {!mine && <p className="template-note">{t('templates.builtInLocked')}</p>}
      </div>
    </>
  );
}
/**
 * *Save as template…* (8.12): the name to save it under, the project's own to
 * begin with. A name a template already has is said, with *Replace* to write
 * over it; nothing is replaced without that.
 */
export function SaveTemplateDialog({
  initialName,
  onSave,
  onClose,
}: {
  initialName: string;
  /** Resolves with what was said back: null once saved, or the words of why not. */
  onSave: (name: string, replace: boolean) => Promise<{ said: string; taken: boolean } | null>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [problem, setProblem] = useState<{ said: string; taken: boolean } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const formId = useId();
  // Chosen whole as it opens, so a name typed replaces it; the frame focuses it.
  useLayoutEffect(() => {
    field.current?.select();
  }, []);

  const save = (replace: boolean): void => {
    void onSave(name, replace).then(setProblem);
  };

  return (
    <Dialog
      title={t('templates.saveTitle')}
      kind="asks"
      asking={field}
      testId="save-template-dialog"
      onClose={onClose}
      main={
        problem?.taken === true
          ? {
              label: t('templates.replace'),
              danger: true,
              testId: 'template-replace',
              onClick: () => save(true),
            }
          : { label: t('templates.save'), testId: 'template-save', form: formId }
      }
    >
      <form
        id={formId}
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          save(false);
        }}
      >
        <label className="field">
          <span>{t('templates.saveName')}</span>
          <input
            ref={field}
            id="template-name"
            data-testid="template-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setProblem(null);
            }}
          />
        </label>
        {problem !== null && (
          <p className="status-error" role="alert" data-testid="template-problem">
            {problem.said}
          </p>
        )}
      </form>
    </Dialog>
  );
}
