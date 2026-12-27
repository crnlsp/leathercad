import type { Page } from '@playwright/test';

/** The field of Properties whose label starts with these words. */
export const labelledField = (window: Page, label: string) =>
  window
    .getByTestId('property-panel')
    .locator('label', { hasText: new RegExp(`^${label}`) })
    .locator('input');

/** Properties' fields for where the selection is. */
export const position = (window: Page) =>
  window.getByTestId('property-panel').getByTestId('position-fields');

/** One of them, by its label. */
export const field = (window: Page, name: string) => position(window).getByLabel(name);

/** Opens *Move by*, whose Right, Up and Move wait behind it. */
export async function openMoveBy(window: Page): Promise<void> {
  const toggle = position(window).getByTestId('move-by-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

/** Types a value into one of them, and enters it. */
export async function type(window: Page, name: string, text: string): Promise<void> {
  const input = field(window, name);
  await input.fill(text);
  await input.press('Enter');
}
