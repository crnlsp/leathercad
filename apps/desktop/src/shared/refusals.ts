/**
 * Refusals the main process makes on purpose, as codes the renderer words
 * (ADR 0018). Only an error's message crosses IPC — Electron drops its class
 * and its fields — so the message is the code.
 */
export const REFUSAL = {
  /** A path no dialog, recent entry or launch granted (`pathGrants.ts`). */
  notGranted: 'LEATHERCAD_PATH_NOT_GRANTED',
  /** A file for the system's viewer that is not a granted PDF. */
  notViewable: 'LEATHERCAD_NOT_VIEWABLE',
  /** The Trash asked to take something other than a project file. */
  notAProject: 'LEATHERCAD_NOT_A_PROJECT_FILE',
  /** A folder where a project's file should be. */
  folder: 'LEATHERCAD_FOLDER',
  /** A project's file larger than one may be, refused before it is read. */
  tooLarge: 'LEATHERCAD_FILE_TOO_LARGE',
  /** A dropped file whose name is no project's. */
  otherKind: 'LEATHERCAD_OTHER_KIND_OF_FILE',
  /** A dropped file that is on no disk: out of a browser, or an archive not unpacked. */
  noPlace: 'LEATHERCAD_NO_PLACE_ON_DISK',
  /** A dropped project past `DROP_LIMIT`. */
  tooManyDropped: 'LEATHERCAD_TOO_MANY_DROPPED',
  /** A template that is not there any more. */
  noSuchTemplate: 'LEATHERCAD_NO_SUCH_TEMPLATE',
  /** New words for a template whose kept ones could not be read, so were not shown. */
  notShown: 'LEATHERCAD_TEMPLATE_WORDS_NOT_SHOWN',
} as const;

/** How many projects one drop on the window opens (8.12), those open already not counted. */
export const DROP_LIMIT = 20;
