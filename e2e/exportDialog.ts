import { expect, type Page } from '@playwright/test';

/**
 * *Export PDF* as the paper is (U.30): the one export dialog opens on PDF with
 * *Export* focused, so one Enter asks where the file goes.
 */
export async function exportPdf(window: Page): Promise<void> {
  await window.getByTestId('export-pdf').click();
  await expect(window.getByTestId('export-go')).toBeFocused();
  await window.keyboard.press('Enter');
}
