import { expect, type Locator } from '@playwright/test';

/** An option of an open `Select`, by its value or by the words it shows. */
export type Choice = string | { readonly label: string } | { readonly index: number };

/** A closed `Select`'s list, opened: what the maker sees once it is pressed. */
export async function openSelect(select: Locator): Promise<Locator> {
  // A field's name is its list's too, so one found by name is told apart.
  const button = select.and(select.page().getByRole('combobox'));
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const id = await button.getAttribute('aria-controls');
  return select.page().locator(`[id="${String(id)}"]`);
}

/** Chooses from the app's own select (U.28), as a maker does by the pointer. */
export async function choose(select: Locator, choice: Choice): Promise<void> {
  const list = await openSelect(select);
  const option =
    typeof choice === 'string'
      ? list.locator(`[role="option"][data-value="${choice}"]`)
      : 'label' in choice
        ? list.getByRole('option', { name: choice.label, exact: true })
        : list.getByRole('option').nth(choice.index);
  await option.click();
  await expect(list).toHaveCount(0);
}

/** That a select's chosen value is `value`: what `toHaveValue` says of a field. */
export async function expectChosen(select: Locator, value: string): Promise<void> {
  await expect(select).toHaveAttribute('data-value', value);
}

/** The words a closed select shows: its chosen option's. */
export function shownIn(select: Locator): Locator {
  return select.locator('.select-value > span:not(.select-sizer)');
}
