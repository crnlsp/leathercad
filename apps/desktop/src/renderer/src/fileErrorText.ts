import { ResourceLimitError } from '@leathercad/core';
import {
  CURRENT_FORMAT_VERSION,
  InvalidProjectFileError,
  NewerFormatError,
  UnsavableProjectError,
} from '@leathercad/persist';

import type { Translate } from '../../shared/i18n.js';
import { REFUSAL } from '../../shared/refusals.js';
import { PdfWriterError } from './pdfWriter.js';
import { refusalOf } from './platformBridge.js';
import { NotRecoverableError, OpenElsewhereError, projectNameOf } from './projectTabs.js';
import { describeProblemWithSubject } from './problemText.js';

/**
 * A file error in the interface's words (ADR 0018): every refusal below
 * `apps/desktop` arrives as a fact — a persist refusal, a resource limit, an
 * operating system's error code, a main-process refusal — and is worded here.
 * Only an error nothing expected is said with its own detail, inside words of
 * the app's.
 */
export function fileErrorText(error: unknown, t: Translate): string {
  if (error instanceof ResourceLimitError) {
    // An *Accept* refused, not a file too large: what to do is the maker's to be told.
    if (error.resource === 'acceptedSize') return t('problems.acceptedFull');
    return t('file.resourceLimit', tooMuch(error, t));
  }
  if (error instanceof NewerFormatError) {
    return t(error.savedBy === undefined ? 'file.newer' : 'file.newerNamed', {
      version: error.savedBy ?? '',
      format: error.fileVersion,
      current: CURRENT_FORMAT_VERSION,
    });
  }
  if (error instanceof InvalidProjectFileError) return refusalText(error, t);
  if (error instanceof UnsavableProjectError) {
    // A save, not a damaged file (QA2): where the schema broke, when it says.
    const { reason } = error;
    if (reason instanceof ResourceLimitError) {
      return t('file.unsavableTooMuch', tooMuch(reason, t));
    }
    const { refusal } = reason;
    const where = refusal.kind === 'schema' ? refusal.where[0] : undefined;
    return where === undefined ? t('file.unsavable') : t('file.unsavableAt', { where });
  }
  if (error instanceof NotRecoverableError) return t('file.notRecoverable');
  if (error instanceof OpenElsewhereError) {
    return t('file.openElsewhere', { name: projectNameOf(error.path) });
  }
  if (error instanceof PdfWriterError) {
    return t(error.kind === 'failed' ? 'file.pdfFailed' : 'file.pdfUnavailable', {
      reason: error.detail,
    });
  }
  const said = refusalOf(error);
  return systemText(said, t) ?? t('file.unexpected', { reason: said });
}

/** As `fileErrorText`, of a file to read, for which *choose another place* is no advice. */
export function readErrorText(error: unknown, t: Translate): string {
  const code = codeOf(refusalOf(error));
  return code === 'EACCES' || code === 'EPERM'
    ? t('file.system.unreadable')
    : fileErrorText(error, t);
}

const tooMuch = ({ resource, limit }: ResourceLimitError, t: Translate) => ({
  resource: t(`file.resources.${resource}`),
  limit,
});

/** Why recovery copies are not being written, and what that leaves the maker to do. */
export function unwrittenText(error: unknown, t: Translate): string {
  const reason = refusalOf(error);
  switch (codeOf(reason)) {
    case 'ENOSPC':
    case 'EDQUOT':
      return t('recovery.unwritten.full');
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
      return t('recovery.unwritten.denied');
    default:
      return t('recovery.unwritten.other', { reason });
  }
}

function refusalText(error: InvalidProjectFileError, t: Translate): string {
  const refusal = error.refusal;
  switch (refusal.kind) {
    case 'not-an-archive':
      return t('file.notArchive');
    case 'not-a-project':
      return t('file.notProject');
    case 'entry-missing':
      return t('file.entryMissing', { entry: refusal.entry });
    case 'not-json':
      return t('file.notJson', { entry: refusal.entry });
    case 'schema': {
      const [where] = refusal.where;
      return where === undefined
        ? t('file.schema', { entry: refusal.entry })
        : t('file.schemaAt', { entry: refusal.entry, where });
    }
    case 'design':
      return t('file.invalid', {
        problems: error.problems.map((p) => describeProblemWithSubject(p, t)).join(' '),
      });
    case 'not-the-copy':
      return t('pieces.pasteFailed');
    default:
      return refusal satisfies never;
  }
}

/** The system's code an error's words start with, if they do. */
export function codeOf(said: string): string | undefined {
  return /^[A-Z_]+/.exec(said)?.[0];
}

/**
 * An operating system's refusal, or the main process's, by its code. Node
 * starts an error's message with its code (`ENOENT: no such file…`), and that
 * message is all that crosses IPC; the main process's own refusals are codes
 * (`REFUSAL`).
 */
function systemText(said: string, t: Translate): string | null {
  switch (codeOf(said)) {
    case 'ENOENT':
      return t('file.system.notFound');
    case 'EACCES':
    case 'EPERM':
      return t('file.system.denied');
    case 'ENOSPC':
    case 'EDQUOT':
      return t('file.system.full');
    case 'EROFS':
      return t('file.system.readOnly');
    case REFUSAL.folder:
      return t('file.system.folder');
    case REFUSAL.tooLarge:
      return t('file.system.tooLarge');
    case REFUSAL.notGranted:
      return t('file.system.notGranted');
    case REFUSAL.notViewable:
      return t('file.system.notViewable');
    case REFUSAL.notAProject:
      return t('file.system.notAProject');
    case REFUSAL.noSuchTemplate:
      return t('file.system.noSuchTemplate');
    default:
      return null;
  }
}
