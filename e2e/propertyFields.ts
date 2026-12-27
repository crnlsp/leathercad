import type { Page } from '@playwright/test';

/** Properties' fields for where the selection is. */
export const position = (window: Page) =>
  window.getByTestId('property-panel').getByTestId('position-fields');

/** One of them, by its label. */
export const field = (window: Page, name: string) => position(window).getByLabel(name);

/** Types a value into one of them, and enters it. */
export async function type(window: Page, name: string, text: string): Promise<void> {
  const input = field(window, name);
  await input.fill(text);
  await input.press('Enter');
}
