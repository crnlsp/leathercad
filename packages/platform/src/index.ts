/**
 * @leathercad/platform — the operating-system boundary.
 *
 * This is the ONLY way application code touches the OS. Everything above the
 * editor layer depends on this interface; nothing depends on Electron except
 * apps/desktop, which supplies the implementation.
 *
 * That is what keeps the shell replaceable: swapping Electron for Tauri means
 * writing another PlatformHost, not rewriting the app. See ADR 0002 and
 * docs/architecture.md §5.
 *
 * The interface grows as slices need it.
 */

export type {
  TemplateShow,
  TemplateSort,
  TemplateEntry,
  TemplateSave,
  KeptSession,
  OpenSessionTab,
  CopyFate,
  DroppedFiles,
  UnopenedFile,
  UnreadCopy,
  TabCamera,
  OutsideChange,
  ProjectSave,
  FileRename,
  OpenSession,
  PlatformHost,
  ProblemReport,
  ReportFacts,
  ReportOutcome,
  OpenDialogOptions,
  SaveDialogOptions,
  FileFilter,
  HardwareItem,
  Iron,
  LeatherAreaUnit,
  MenuAction,
  FirstPiece,
  Preferences,
  PrintJob,
  Printer,
  PrinterList,
  RecentFile,
  RecentOutcome,
  RecoveredCopy,
  UpdateAnswer,
  UpdateStatus,
  Updater,
} from './host.js';
export { DEFAULT_PREFERENCES, FIRST_PIECE_STEPS, STARTER_HARDWARE, STARTER_IRONS } from './host.js';
export { systemIdSource } from './systemIdSource.js';
