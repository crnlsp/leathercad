import type { Problem } from '@leathercad/domain';
import type { ReactNode } from 'react';

import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import type { IconName } from './icons/names.js';
import { MenuButton } from './Menu.js';
import { describeProblem } from './problemText.js';
import { ActionButton, type ActionProps } from './ReasonedButton.js';

/**
 * What can be done, in one look: an icon over its word, every tile in a row the
 * same size and the row always full. Three to a row, two where there are two or
 * four, so none is left with a hole beside it.
 */
export function Tiles({ children, dense = false }: { children: ReactNode; dense?: boolean }) {
  return <div className={dense ? 'tiles dense' : 'tiles'}>{children}</div>;
}

/** One action, refused by saying why rather than by being absent (X1). */
export function Tile({
  icon,
  reason = null,
  children,
  ...action
}: Omit<ActionProps, 'variant' | 'onPoint'> & {
  readonly icon: ReactNode;
  readonly reason?: Problem | string | null;
}) {
  const { t } = useI18n();
  const why = reason === null || typeof reason === 'string' ? reason : describeProblem(reason, t);
  return (
    <ActionButton {...action} variant="tile" reason={why}>
      {icon}
      <span className="tile-words">{children}</span>
    </ActionButton>
  );
}

/** One of the ways a `MenuTile` does its thing. */
export interface TileChoice {
  /** Its `data-testid`. */
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly reason: Problem | null;
  readonly onChoose: () => void;
}

/**
 * An action done one of a few ways, asked for in a menu: which way to flip,
 * where the mirror copy goes. A way that cannot be taken stays in the menu and
 * says why; when none can, the tile itself is refused, so a menu never opens on
 * nothing.
 */
export function MenuTile({
  icon,
  words,
  hint,
  testId,
  align = 'start',
  choices,
}: {
  readonly icon: ReactNode;
  readonly words: string;
  /** What it does, whichever way is chosen. */
  readonly hint: string;
  readonly testId: string;
  /** The edge its menu lines up with: the one towards the middle of the panel. */
  readonly align?: 'start' | 'end';
  readonly choices: readonly TileChoice[];
}) {
  const { t } = useI18n();
  const refused = choices.every((choice) => choice.reason !== null);
  if (refused) {
    return (
      <Tile
        icon={icon}
        testId={testId}
        reason={choices[0]?.reason ?? null}
        onClick={() => undefined}
      >
        {words}
      </Tile>
    );
  }
  return (
    <MenuButton
      label={words}
      tooltip={hint}
      testId={testId}
      align={align}
      className="tool tile"
      entries={choices.map(({ reason, ...choice }) => ({
        kind: 'item',
        ...choice,
        refusal: reason === null ? undefined : describeProblem(reason, t),
      }))}
    >
      {icon}
      <span className="tile-words">{words}</span>
      <span className="tile-more">
        <Icon of="chevron-down" size={10} />
      </span>
    </MenuButton>
  );
}
