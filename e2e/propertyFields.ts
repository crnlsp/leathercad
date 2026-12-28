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

/** Flips what is selected, from the menu of its *Flip* tile. */
export async function flip(window: Page, way: 'horizontal' | 'vertical'): Promise<void> {
  await window.getByTestId('property-panel').getByTestId('flip').click();
  await window.getByTestId(`flip-${way}`).click();
}

/** Opens the menu of the *Mirror copy* tile: to the right, below, across the fold. */
export async function openMirror(window: Page): Promise<void> {
  await window.getByTestId('property-panel').getByTestId('mirror').click();
}

/** Copies what is selected, reflected, to the place named. */
export async function mirror(
  window: Page,
  where: 'horizontal' | 'vertical' | 'across-fold',
): Promise<void> {
  await openMirror(window);
  await window.getByTestId(`mirror-${where}`).click();
}
