import { extname, isAbsolute, sep } from 'node:path';

import { COORDINATE_LIMIT_MM, cleanName, quantise } from '@leathercad/core';
import {
  IRON_STYLES,
  LAYER_ROLES,
  ORIENTATIONS,
  PAPER_NAMES,
  fastenerCovers,
  isHardwareName,
} from '@leathercad/domain';
import {
  DEFAULT_PREFERENCES,
  FIRST_PIECE_STEPS,
  type FirstPiece,
  type HardwareItem,
  type Iron,
  type Preferences,
  type TemplateShow,
  type TemplateSort,
} from '@leathercad/platform';

import { readBindings } from '../renderer/src/rebind.js';
import { isLanguagePreference } from '../shared/i18n.js';
import { OwnFile } from './ownFile.js';

/** Quit is macOS's own ⌘Q there, and not a key the maker changes (U.12). */
const IS_MAC = process.platform === 'darwin';

/** How many recent projects the Project menu lists (8.2, 8.7). */
export const RECENT_LIMIT = 10;

/** `preferences.json` as it is on disk (docs/file-format.md §6). */
interface StoredPreferences extends Preferences {
  /**
   * The file's version (U.10). Always 2 as this code reads and writes it:
   * version 1 never recorded a legend choice, so a version 1 file is reset to
   * the new default once and read back as version 2.
   */
  readonly version: 2;
  /** Absolute paths, most recent first. None of them pinned. */
  readonly recentFiles: readonly string[];
  /**
   * The projects pinned to the top of the recent list (8.12), in the order
   * pinned. Never pushed off it by newer ones, and kept by *Clear list*.
   */
  readonly pinnedFiles: readonly string[];
  /** The projects open in tabs when the app last closed, in their order (8.12). */
  readonly session: Session;
}

/**
 * The tabs to open again at the next start (8.12), in the strip's order, and
 * which was in front. Each is a project's file, or work kept unsaved as the
 * window closed — *Keep unsaved projects* in Settings — or both: a file with
 * changes not yet saved to it. Each comes back on the view and at the place
 * and zoom it was left.
 */
export interface Session {
  readonly tabs: readonly SessionTab[];
  /** An index into `tabs`, or null. */
  readonly active: number | null;
}

export interface SessionTab {
  readonly path: string | null;
  /** A kept copy's name: the tab's id, a ULID. */
  readonly kept: string | null;
  readonly view: 'design' | 'sheets';
  /** Where the board was looking, in millimetres, and at what zoom; null for a fit. */
  /** The file's modification time as the app last knew it, for a tab with kept work (QA3). */
  readonly seen?: number;
  readonly camera: { readonly x: number; readonly y: number; readonly percent: number } | null;
}

/**
 * How many saved projects a start opens again, at most. Work kept unsaved is
 * always opened again, however much there is: nothing else has it (QA3).
 */
export const SESSION_LIMIT = 30;

const NO_SESSION: Session = { tabs: [], active: null };

const EMPTY: StoredPreferences = {
  version: 2,
  ...DEFAULT_PREFERENCES,
  recentFiles: [],
  pinnedFiles: [],
  session: NO_SESSION,
};

/** How many projects may be pinned. */
export const PIN_LIMIT = 20;

/** The preferences that are on or off. */
const FLAGS = [
  'legendOpen',
  'selectionBar',
  'smartGuides',
  'keepUnsaved',
  'toolRailCollapsed',
  'partsFolded',
  'propertiesFolded',
  'templatePinnedFolded',
] as const;

/**
 * Reads `preferences.json`, keeping whatever of it is still usable.
 *
 * A preferences file is the one file the app writes that no one would miss,
 * so a damaged one never stops the app starting and never raises a question:
 * each field that is not what it should be falls back on its own, and the
 * rest is kept. A newer version's extra fields are ignored rather than
 * refused — this is not a project, and nothing is lost by not reading them.
 */
export function parsePreferences(text: string | null): StoredPreferences {
  if (text === null) return EMPTY;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return EMPTY;
  }
  if (typeof raw !== 'object' || raw === null) return EMPTY;
  return fromRecord(raw as Record<string, unknown>);
}

/** Whether `preferences.json` holds a list of open tabs, empty or not. */
function saysSession(text: string | null): boolean {
  try {
    const raw = JSON.parse(text ?? '') as { session?: { tabs?: unknown; projects?: unknown } };
    return Array.isArray(raw.session?.tabs) || Array.isArray(raw.session?.projects);
  } catch {
    return false;
  }
}

function fromRecord(record: Record<string, unknown>): StoredPreferences {
  const flag = (key: (typeof FLAGS)[number]): boolean =>
    typeof record[key] === 'boolean' ? record[key] : DEFAULT_PREFERENCES[key];

  // Version 1 wrote `legendOpen: false` out whenever any preference changed,
  // so a stored false cannot be told from the old default (U.10, R-09). A
  // version 1 file — the version absent, or 1 — takes the new default; version
  // 2 records a real choice, and a newer version's is honoured too.
  const storedVersion = typeof record['version'] === 'number' ? record['version'] : 1;
  const legendOpen = storedVersion >= 2 ? flag('legendOpen') : DEFAULT_PREFERENCES.legendOpen;

  const recent = Array.isArray(record['recentFiles'])
    ? record['recentFiles'].filter(isProjectPath)
    : [];
  const pinned = Array.isArray(record['pinnedFiles'])
    ? [...new Set(record['pinnedFiles'].filter(isProjectPath))].slice(0, PIN_LIMIT)
    : [];
  // A file from before My tools has no list, and starts from the starter
  // irons; a list the maker emptied stays empty.
  const irons = readIrons(record['irons']) ?? DEFAULT_PREFERENCES.irons;
  // Absent before 9.3b: the starter hardware, and just a hole.
  const hardware = readHardware(record['hardware']) ?? DEFAULT_PREFERENCES.hardware;
  const thickness = record['leatherThicknessMm'];
  const ease = record['pocketEaseMm'];

  return {
    version: 2,
    legendOpen,
    // Absent before U.17: on, the default.
    selectionBar: flag('selectionBar'),
    // Absent before 3.20: on, the default.
    smartGuides: flag('smartGuides'),
    // Absent before 8.12: off, the default.
    keepUnsaved: flag('keepUnsaved'),
    // Absent before 8.14: by name, all of them.
    templateSort: isTemplateSort(record['templateSort'])
      ? record['templateSort']
      : DEFAULT_PREFERENCES.templateSort,
    templateShow: isTemplateShow(record['templateShow'])
      ? record['templateShow']
      : DEFAULT_PREFERENCES.templateShow,
    templatePinnedFolded: flag('templatePinnedFolded'),
    toolRailCollapsed: flag('toolRailCollapsed'),
    partsFolded: flag('partsFolded'),
    propertiesFolded: flag('propertiesFolded'),
    // A language this version does not support — one chosen in a newer
    // version, or a preview tried in `pnpm dev` — follows the system rather
    // than stopping the app starting.
    language: isLanguagePreference(record['language'])
      ? record['language']
      : DEFAULT_PREFERENCES.language,
    // Absent before 9.32: millimetres, dm² and A4, as it was.
    ...DEFAULT_UNITS,
    ...readUnits(record),
    irons,
    defaultIronId: defaultAmong(irons, record['defaultIronId']),
    hardware,
    lastHardwareId: hardware.find(({ id }) => id === record['lastHardwareId'])?.id ?? null,
    stitchMarginMm: readLength(record['stitchMarginMm']) ?? DEFAULT_PREFERENCES.stitchMarginMm,
    leatherThicknessMm: thickness === null ? null : (readLength(thickness) ?? null),
    // Absent before 9.14b: not set, so a new pocket requirement starts with none.
    pocketEaseMm: ease === null ? null : (readLength(ease) ?? null),
    // Each key the maker changed, kept only if this version can use it (U.12).
    keyBindings: readBindings(record['keyBindings'], IS_MAC),
    // Absent before 6.4: every layer.
    exportRoles: readExportRoles(record['exportRoles']) ?? null,
    // Absent before 1.8: the system's default printer.
    lastPrinter: readPrinter(record['lastPrinter']) ?? null,
    // Absent before 9.42: not offered, to a maker who knows the app.
    firstPiece: readFirstPiece(record['firstPiece']) ?? DEFAULT_PREFERENCES.firstPiece,
    recentFiles: [...new Set(recent)]
      .filter((path) => !pinned.includes(path))
      .slice(0, RECENT_LIMIT),
    // Absent before 8.12: nothing pinned.
    pinnedFiles: pinned,
    // Absent before 8.12: nothing to open again.
    session: readSession(record['session']),
  };
}

/** The units lengths and leather are shown in, and the paper a new project starts on (9.32). */
type Units = Pick<
  Preferences,
  'lengthUnit' | 'leatherAreaUnit' | 'newProjectPaper' | 'newProjectOrientation'
>;

const DEFAULT_UNITS: Units = {
  lengthUnit: DEFAULT_PREFERENCES.lengthUnit,
  leatherAreaUnit: DEFAULT_PREFERENCES.leatherAreaUnit,
  newProjectPaper: DEFAULT_PREFERENCES.newProjectPaper,
  newProjectOrientation: DEFAULT_PREFERENCES.newProjectOrientation,
};

/** Those of them a record says, each only if it is one the app has. */
function readUnits(record: Record<string, unknown>): Partial<Units> {
  const length = (['mm', 'in'] as const).find((unit) => unit === record['lengthUnit']);
  const area = (['dm2', 'ft2'] as const).find((unit) => unit === record['leatherAreaUnit']);
  const paper = PAPER_NAMES.find((name) => name === record['newProjectPaper']);
  const orientation = ORIENTATIONS.find((way) => way === record['newProjectOrientation']);
  return {
    ...(length === undefined ? {} : { lengthUnit: length }),
    ...(area === undefined ? {} : { leatherAreaUnit: area }),
    ...(paper === undefined ? {} : { newProjectPaper: paper }),
    ...(orientation === undefined ? {} : { newProjectOrientation: orientation }),
  };
}

/**
 * What a first run starts with, by the system's own language, the first of
 * `systemLanguages` (9.32, E7): inches, square feet and Letter where it is
 * English as the US or Canada write it, and the defaults anywhere else.
 */
export function firstRunPreferences(systemLanguages: readonly string[]): Partial<Preferences> {
  const first = systemLanguages[0]?.replace(/\..*$/, '').replaceAll('_', '-') ?? '';
  return /^en-(US|CA)(-|$)/i.test(first)
    ? { lengthUnit: 'in', leatherAreaUnit: 'ft2', newProjectPaper: 'Letter' }
    : {};
}

const ULID = /^[0-9A-Z]{26}$/;

/**
 * The tabs to open again, tidied: each with a project path, a kept copy's
 * name or both, its view, and a camera of finite numbers — and an active one
 * that is among them. Anything else is no session. A session written before
 * views and kept work, `{ projects, active }`, is read as those tabs.
 */
export function readSession(value: unknown): Session {
  if (typeof value !== 'object' || value === null) return NO_SESSION;
  const record = value as Record<string, unknown>;
  if (Array.isArray(record['projects'])) {
    const paths = [...new Set(record['projects'].filter(isProjectPath))].slice(0, SESSION_LIMIT);
    const at = paths.indexOf(record['active'] as string);
    return {
      tabs: paths.map((path) => ({ path, kept: null, view: 'design', camera: null })),
      active: at === -1 ? null : at,
    };
  }
  if (!Array.isArray(record['tabs'])) return NO_SESSION;
  const tabs: SessionTab[] = [];
  const seen = new Set<string>();
  let saved = 0;
  let active: number | null = null;
  for (const [index, entry] of (record['tabs'] as unknown[]).entries()) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { path, kept, view, camera, seen: at } = entry as Record<string, unknown>;
    const file = isProjectPath(path) && !seen.has(path) ? path : null;
    const copy = typeof kept === 'string' && ULID.test(kept) ? kept : null;
    if (file === null && copy === null) continue;
    if (copy === null && ++saved > SESSION_LIMIT) continue;
    if (index === record['active']) active = tabs.length;
    if (file !== null) seen.add(file);
    tabs.push({
      path: file,
      kept: copy,
      view: view === 'sheets' ? 'sheets' : 'design',
      camera: readCamera(camera),
      ...(typeof at === 'number' && Number.isFinite(at) ? { seen: at } : {}),
    });
  }
  return { tabs, active };
}

/** A tab for a kept copy and nothing else known of it. */
export function tabOfCopy(kept: string): SessionTab {
  return { path: null, kept, view: 'design', camera: null };
}

function readCamera(value: unknown): SessionTab['camera'] {
  if (typeof value !== 'object' || value === null) return null;
  const { x, y, percent } = value as Record<string, unknown>;
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (!finite(x) || !finite(y) || !finite(percent)) return null;
  if (Math.abs(x) > 1e6 || Math.abs(y) > 1e6 || percent <= 0 || percent > 1e5) return null;
  return { x, y, percent };
}

function isTemplateSort(value: unknown): value is TemplateSort {
  return (
    value === 'name' ||
    value === 'name-desc' ||
    value === 'recent' ||
    value === 'newest' ||
    value === 'oldest'
  );
}

function isTemplateShow(value: unknown): value is TemplateShow {
  return value === 'all' || value === 'builtin' || value === 'mine';
}

/** A length a maker could have typed: finite, above zero, within what a project holds, on the storage grid. */
function readLength(value: unknown): number | undefined {
  return typeof value === 'number' && value > 0 && value <= COORDINATE_LIMIT_MM
    ? quantise(value)
    : undefined;
}

/**
 * The usable irons of a list, tidied, or `undefined` when it is not a list.
 * Each needs an id not seen before, a name, and a pitch that is a length; the
 * domain's own floor is the field's and the hole set's to enforce.
 */
function readIrons(value: unknown): Iron[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const irons: Iron[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, name, pitchMm, style } = entry as Record<string, unknown>;
    const pitch = readLength(pitchMm);
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    if (typeof name !== 'string' || name.trim() === '' || pitch === undefined) continue;
    seen.add(id);
    // A style this version does not know is let go, and the iron reads as French.
    const known = IRON_STYLES.find((each) => each === style);
    irons.push({
      id,
      name: name.trim(),
      pitchMm: pitch,
      ...(known === undefined ? {} : { style: known }),
    });
  }
  return irons;
}

const HARDWARE_TYPES: readonly HardwareItem['type'][] = [
  'rivet',
  'snap',
  'screw',
  'eyelet',
  'stud',
  'other',
];

/**
 * The usable hardware of a list, tidied, or `undefined` when it is not a list.
 * Each needs an id not seen before and a name. A size that is no length is not
 * said, rather than taking the maker's entry with it; nor is a hole its
 * hardware would fall through, since only the maker knows which is wrong.
 */
function readHardware(value: unknown): HardwareItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const hardware: HardwareItem[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, name, type, holeMm, widthMm } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    if (typeof name !== 'string' || !isHardwareName(name)) continue;
    seen.add(id);
    const hole = readLength(holeMm) ?? null;
    const width = readLength(widthMm) ?? null;
    const falls = hole !== null && width !== null && !fastenerCovers(width, quantise(hole / 2));
    hardware.push({
      id,
      name: cleanName(name).trim(),
      // A type this version does not know is let go, as an iron's style is.
      type: HARDWARE_TYPES.find((each) => each === type) ?? 'other',
      holeMm: falls ? null : hole,
      widthMm: width,
    });
  }
  return hardware;
}

/**
 * The layer roles of an export that are layer roles of the domain, each once and in the
 * order kept, or `undefined` when it is not a list. A role this version does
 * not export is let go rather than refusing the rest.
 */
function readExportRoles(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [...new Set(value)].filter((role) => LAYER_ROLES.some((known) => known === role));
}

/** The default iron: the one named, if the maker still has it, else the first. */
function defaultAmong(irons: readonly Iron[], id: unknown): string | null {
  return irons.find((iron) => iron.id === id)?.id ?? irons[0]?.id ?? null;
}

/** Only the changes that are preferences, and of the right type. */
export function validChanges(changes: unknown): Partial<Preferences> {
  if (typeof changes !== 'object' || changes === null) return {};
  const record = changes as Record<string, unknown>;
  const out: { -readonly [K in keyof Preferences]?: Preferences[K] } = {};
  for (const key of FLAGS) {
    const value = record[key];
    if (typeof value === 'boolean') out[key] = value;
  }
  if (isLanguagePreference(record['language'])) out.language = record['language'];
  if (isTemplateSort(record['templateSort'])) out.templateSort = record['templateSort'];
  if (isTemplateShow(record['templateShow'])) out.templateShow = record['templateShow'];
  Object.assign(out, readUnits(record));
  const irons = readIrons(record['irons']);
  if (irons !== undefined) out.irons = irons;
  if (typeof record['defaultIronId'] === 'string' || record['defaultIronId'] === null)
    out.defaultIronId = record['defaultIronId'];
  const hardware = readHardware(record['hardware']);
  if (hardware !== undefined) out.hardware = hardware;
  if (typeof record['lastHardwareId'] === 'string' || record['lastHardwareId'] === null)
    out.lastHardwareId = record['lastHardwareId'];
  const margin = readLength(record['stitchMarginMm']);
  if (margin !== undefined) out.stitchMarginMm = margin;
  const thickness = record['leatherThicknessMm'];
  const thicknessMm = readLength(thickness);
  if (thickness === null) out.leatherThicknessMm = null;
  else if (thicknessMm !== undefined) out.leatherThicknessMm = thicknessMm;
  const ease = record['pocketEaseMm'];
  const easeMm = readLength(ease);
  if (ease === null) out.pocketEaseMm = null;
  else if (easeMm !== undefined) out.pocketEaseMm = easeMm;
  if (record['keyBindings'] !== undefined) {
    out.keyBindings = readBindings(record['keyBindings'], IS_MAC);
  }
  if (record['exportRoles'] === null) out.exportRoles = null;
  else {
    const roles = readExportRoles(record['exportRoles']);
    if (roles !== undefined) out.exportRoles = roles;
  }
  const printer = readPrinter(record['lastPrinter']);
  if (printer !== undefined) out.lastPrinter = printer;
  const piece = readFirstPiece(record['firstPiece']);
  if (piece !== undefined) out.firstPiece = piece;
  return out;
}

/** How far the first piece has got (9.42), or `undefined` when any of it is not what it should be. */
function readFirstPiece(value: unknown): FirstPiece | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { shown, done, path, askAfter } = value as Record<string, unknown>;
  if (typeof shown !== 'boolean') return undefined;
  if (typeof done !== 'number' || !Number.isInteger(done)) return undefined;
  if (done < 0 || done > FIRST_PIECE_STEPS) return undefined;
  if (path !== null && !isProjectPath(path)) return undefined;
  if (askAfter !== null && !isDay(askAfter)) return undefined;
  return { shown, done, path, askAfter };
}

const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** A printer's name, or null for none yet; undefined for what is neither. */
function readPrinter(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === 'string' && value !== '' && value.length <= 255 ? value : undefined;
}

/** A path the recent list may hold: an absolute path to a project file. */
export function isProjectPath(path: unknown): path is string {
  return typeof path === 'string' && isAbsolute(path) && extname(path).toLowerCase() === '.lcp';
}

/**
 * A path as the maker reads it (8.7): the home directory as `~`, and only the
 * home directory itself — not a sibling whose name starts the same.
 */
export function shownPath(path: string, home: string): string {
  return home !== '' && path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path;
}

/** The recent list with `path` put first, once, and the oldest let go. */
export function withRecent(list: readonly string[], path: string): string[] {
  return [path, ...list.filter((entry) => entry !== path)].slice(0, RECENT_LIMIT);
}

/**
 * The maker's preferences and recent projects, kept in `preferences.json`
 * (slice 8.2).
 *
 * Owned by the main process: the renderer asks for a change and never names
 * the file. Writes are atomic and one at a time, in the order asked, so two
 * quick toggles cannot land the older one last.
 */
export class PreferencesStore {
  private stored: StoredPreferences;
  private writing: Promise<void> = Promise.resolve();
  /** Changes to the recent projects while the file could not be read, for what it says once it can be. */
  private since: ((from: StoredPreferences) => StoredPreferences)[] = [];
  /** The last write failed: what is on disk is older than `stored`. */
  private unwritten = false;
  /**
   * The file said nothing of the open tabs — damaged, or not there — which is
   * not the same as none: unsaved work may have been kept for them. Until
   * a session is kept again, and the file goes on saying nothing until then.
   */
  private lost = true;

  /** The open tabs were asked for while the file could not be read: the window never had its own. */
  private asked = false;
  /** The projects of those tabs, once read: kept beside the window's, for the next start to open. */
  private unopened: readonly SessionTab[] = [];
  /** What the window shows is not what the file says: it was given before that could be read. */
  private guessed = false;

  private readonly file: OwnFile;
  /** No file was there when it was read, and no first run has been written since. */
  private firstRun = false;

  constructor(file: string) {
    this.file = new OwnFile(file);
    this.stored = EMPTY;
    this.read();
  }

  /**
   * Reads the file into `stored`, with the changes made since the app started
   * on top of it. One the disk will not give up is read again each time it
   * matters, for its lock may be gone by then.
   */
  private read(): void {
    const text = this.file.read();
    this.firstRun = this.file.missing;
    if (this.file.unread !== null) return;
    this.stored = this.since.reduce((from, change) => change(from), parsePreferences(text));
    this.since = [];
    if (saysSession(text)) this.lost = false;
    // Work kept unsaved was handed over all the same, with no list to name it.
    if (this.asked) {
      this.unopened = this.stored.session.tabs.flatMap(({ path, view, camera }) =>
        path === null ? [] : [{ path, kept: null, view, camera }],
      );
    }
  }

  /** Why the file is not being used, for the log; null when it is, or there is none. */
  get trouble(): string | null {
    return this.file.trouble;
  }

  get preferences(): Preferences {
    if (this.file.unread !== null) this.read();
    const {
      version: _version,
      recentFiles: _recent,
      pinnedFiles: _pinned,
      session: _session,
      ...preferences
    } = this.stored;
    return preferences;
  }

  /** The preferences for the window to show: what it changes from here on is a change to these. */
  shown(): Preferences {
    const shown = this.preferences;
    this.guessed = this.file.unread !== null;
    return shown;
  }

  get session(): Session {
    return this.stored.session;
  }

  /** Whether the tabs open when the app last closed are not known, rather than none. */
  get sessionLost(): boolean {
    if (this.file.unread !== null) this.read();
    this.asked = this.file.unread !== null;
    return this.lost;
  }

  /**
   * Keeps the open tabs, for the next start (8.12). On disk already, or on
   * their way there, nothing more is written; settled once they are. While the
   * file cannot be read, they are not kept, nor later: they would let go of
   * the tabs it lists.
   */
  keepSession(session: Session): Promise<void> {
    if (this.file.unread !== null) this.read();
    const next = readSession({ ...session, tabs: [...session.tabs, ...this.unopened] });
    if (this.file.unread !== null) {
      this.stored = { ...this.stored, session: next };
      return Promise.reject(this.file.unread);
    }
    const same = JSON.stringify(next) === JSON.stringify(this.stored.session);
    if (same && !this.lost && !this.unwritten) return this.writing;
    this.lost = false;
    return this.change((from) => ({ ...from, session: next }));
  }

  get recentFiles(): readonly string[] {
    return this.stored.recentFiles;
  }

  get pinnedFiles(): readonly string[] {
    return this.stored.pinnedFiles;
  }

  /** On the recent list, pinned or not: a path the Project menu may open. */
  lists(path: string): boolean {
    return this.stored.recentFiles.includes(path) || this.stored.pinnedFiles.includes(path);
  }

  /**
   * Pins a listed project to the top of the list (8.12), or lets it go back
   * among the recent ones, first. A path not on the list is not pinned.
   */
  pin(path: string, pinned: boolean): Promise<void> {
    if (!this.lists(path)) return Promise.resolve();
    const { pinnedFiles } = this.stored;
    if (pinned) {
      if (pinnedFiles.includes(path) || pinnedFiles.length >= PIN_LIMIT) return Promise.resolve();
      return this.change((from) => ({
        ...from,
        pinnedFiles: [...from.pinnedFiles, path],
        recentFiles: from.recentFiles.filter((entry) => entry !== path),
      }));
    }
    if (!pinnedFiles.includes(path)) return Promise.resolve();
    return this.change((from) => ({
      ...from,
      pinnedFiles: from.pinnedFiles.filter((entry) => entry !== path),
      recentFiles: withRecent(from.recentFiles, path),
    }));
  }

  /**
   * Starts a first run's preferences from the system's language (9.32), with
   * the first piece's checklist offered (9.42), once: written at once, so no later start does it again, and never over a file
   * that is there, whatever it says. The caller says whether LeatherCAD ran
   * here before without leaving one.
   */
  seedFirstRun(systemLanguages: readonly string[]): Promise<void> {
    if (!this.firstRun) return Promise.resolve();
    this.firstRun = false;
    return this.update({
      ...firstRunPreferences(systemLanguages),
      firstPiece: { ...DEFAULT_PREFERENCES.firstPiece, shown: true },
    });
  }

  /**
   * Changes what the maker likes. A change is whole — every iron, every key —
   * so one made to what is not in the file would write over what is: it holds
   * for this session, or until the file can be read, and is refused.
   */
  update(changes: unknown): Promise<void> {
    if (this.file.unread !== null) this.read();
    // Read back as the file would be, so the default stays on an iron the
    // maker still has whichever fields the change carried.
    const valid = validChanges(changes);
    const change = (from: StoredPreferences) => fromRecord({ ...from, ...valid });
    if (this.file.unread !== null) {
      this.stored = change(this.stored);
      return Promise.reject(this.file.unread);
    }
    if (this.guessed) return Promise.reject(new Error('the preferences shown are not those kept'));
    return this.change(change);
  }

  noteRecent(path: string): Promise<void> {
    // A pinned project stays where it was pinned.
    if (!isProjectPath(path) || this.stored.pinnedFiles.includes(path)) return Promise.resolve();
    return this.change((from) => ({ ...from, recentFiles: withRecent(from.recentFiles, path) }));
  }

  /** Takes a project off the list, pinned or not: gone, or removed by the maker (8.12). */
  forgetRecent(path: string): Promise<void> {
    if (!this.lists(path)) return Promise.resolve();
    return this.change((from) => ({
      ...from,
      recentFiles: from.recentFiles.filter((entry) => entry !== path),
      pinnedFiles: from.pinnedFiles.filter((entry) => entry !== path),
    }));
  }

  /** *Clear list*: the recent projects go; the pinned ones stay, as pinned. */
  clearRecent(): Promise<void> {
    return this.change((from) => ({ ...from, recentFiles: [] }));
  }

  /**
   * Resolves once every change asked for so far is on disk, and rejects with
   * the last write's error if it failed: what a quit waits for, since a
   * change made as the window closes is awaited by no one and would be cut
   * off mid-write.
   */
  async settled(): Promise<void> {
    await this.writing;
    // Changes were refused, not written, if there were any.
    if (this.file.unread !== null) throw this.file.unread;
  }

  /** Makes a change, here and then in the file: never over one that was there and is not known. */
  private change(change: (from: StoredPreferences) => StoredPreferences): Promise<void> {
    if (this.file.unread !== null) this.read();
    this.stored = change(this.stored);
    if (this.file.unread !== null) this.since.push(change);
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        this.unwritten = true;
        await this.file.makeRoom();
        // What is known by now: the file may have been read since this was asked.
        const said = this.lost ? { ...this.stored, session: undefined } : this.stored;
        await this.file.write(said);
        this.unwritten = false;
      });
    return this.writing;
  }
}
