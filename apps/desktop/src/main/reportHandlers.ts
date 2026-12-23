import { readFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { join } from 'node:path';

import type { ReportOutcome } from '@leathercad/platform';
import { app, clipboard, dialog, ipcMain, shell, type BrowserWindow } from 'electron';

import type { I18n } from '../shared/i18n.js';
import { IPC } from '../shared/ipc.js';
import { readReport } from '../shared/report.js';
import { writeFileAtomic } from './atomicWrite.js';
import { bounded } from './bounded.js';
import { stateDirectory } from './diagnostics.js';
import { issueUrlLimit, reportFacts, reportText } from './help.js';
import { OneAtATime } from './oneAtATime.js';
import { openInBrowser } from './openInBrowser.js';
import { sendReport } from './report.js';

/**
 * *Report a problem* (U.36). The renderer hands over the maker's words and
 * choices; the facts, the log, the zip's place and the address are this
 * process's own.
 */
export function registerReportHandlers(
  getWindow: () => BrowserWindow | null,
  words: () => I18n,
): void {
  const facts = () =>
    reportFacts({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      language: words().locale,
    });

  // Waited for only so long: a report matters most when drawing is what is
  // broken, and then the dialog opens without a picture.
  const pictured = bounded(1, 2000);
  ipcMain.handle(IPC.captureWindow, async () => {
    const window = getWindow();
    if (window === null) return null;
    const image = await pictured(() => window.webContents.capturePage());
    const png = image?.toPNG();
    return png === undefined || png.length === 0 ? null : new Uint8Array(png);
  });

  ipcMain.handle(IPC.getReportFacts, () => facts());

  ipcMain.handle(IPC.copyReport, (_event, value: unknown) => {
    clipboard.writeText(reportText(checked(value), facts()));
  });

  /** Where the maker wants the zip. Never granted to the renderer. */
  async function chooseZip(): Promise<string | null> {
    const { t } = words();
    const options = {
      title: t('report.saveTitle'),
      defaultPath: join(app.getPath('downloads'), 'leathercad-report.zip'),
      filters: [{ name: t('report.zipType'), extensions: ['zip'] }],
    };
    const window = getWindow();
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    const chosen = result.canceled ? '' : (result.filePath ?? '');
    if (chosen === '') return null;
    return /\.zip$/i.test(chosen) ? chosen : `${chosen}.zip`;
  }

  const oneReport = new OneAtATime();
  ipcMain.handle(IPC.sendReport, (_event, value: unknown) => {
    const report = checked(value);
    return oneReport.run<ReportOutcome>({ kind: 'cancelled' }, () =>
      sendReport(report, {
        facts: facts(),
        urlLimit: issueUrlLimit(process.platform),
        who: { home: app.getPath('home'), userName: userName() },
        chooseZip,
        writeZip: writeFileAtomic,
        showInFolder: (path) => shell.showItemInFolder(path),
        readLogs,
        openPage: openInBrowser,
        copy: (text) => clipboard.writeText(text),
      }),
    );
  });
}

function checked(value: unknown) {
  const report = readReport(value);
  if (report === null) throw new Error('not a report');
  return report;
}

/** The account's name; none where the system has no entry for it. */
function userName(): string {
  try {
    return userInfo().username;
  } catch {
    return '';
  }
}

/** The log and the one before it (ADR 0015), each bounded by its rollover. */
async function readLogs(): Promise<{ name: string; text: string }[]> {
  const found: { name: string; text: string }[] = [];
  for (const [file, name] of [
    ['main.log', 'leathercad.log'],
    ['main.old.log', 'leathercad.old.log'],
  ] as const) {
    try {
      found.push({ name, text: await readFile(join(stateDirectory(), 'logs', file), 'utf8') });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return found;
}
