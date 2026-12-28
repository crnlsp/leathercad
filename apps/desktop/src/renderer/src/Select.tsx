import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from './icons/Icon.js';
import { focusAfter } from './menus.js';
import { HOMES, opensList, placeList, typedIndex } from './selectList.js';

/** One choice a `Select` offers. */
export interface SelectOption<V extends string = string> {
  readonly value: V;
  readonly label: string;
  /** Shown and reached, so why can be read in its label, but not chosen. */
  readonly disabled?: boolean;
  /** The label's language, where it is not the interface's. */
  readonly lang?: string;
}

/** A list that is open: from which button, on which option, and what was typed to open it, when. */
interface Opening {
  readonly anchor: HTMLElement;
  readonly index: number;
  readonly typed: string;
  readonly at: number;
}

/** How long a pause ends what is being typed to find an option. */
const TYPING_PAUSE_MS = 500;

/**
 * The one select (U.28): a button showing the chosen value, and the list it
 * opens. To a screen reader it is a combobox named by `label`, whose value is
 * the chosen option's words, and the list is a listbox.
 *
 * By the keys: the arrows, Home, End, Enter, Space or a letter open it; the
 * same move in it, and letters find an option; Enter or Space chooses; Escape
 * or Tab leaves it as it was. Its keys go no further, so a letter does not
 * change the tool and Escape does not close the dialog under it.
 *
 * `onChange` hears only a change. `onFocus` and `onBlur` take the button and
 * its list as one control, and `onPoint` hears each option on the way to
 * choosing one, for what is shown elsewhere of it. The value chosen is in
 * `data-value`.
 */
export function Select<V extends string>({
  label,
  value,
  options,
  onChange,
  id,
  testId,
  onFocus,
  onBlur,
  onPoint,
}: {
  /** The accessible name: the same words as the label the maker sees. */
  label: string;
  value: V;
  options: readonly SelectOption<V>[];
  onChange: (value: V) => void;
  /** For a `<label htmlFor>`. */
  id?: string;
  testId?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  /** The option pointed at, by the pointer or the keys; null once the list is closed. */
  onPoint?: ((value: V | null) => void) | undefined;
}) {
  const listId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [opening, setOpening] = useState<Opening | null>(null);
  const current = options.findIndex((option) => option.value === value);
  const shown = options[current];

  const within = (node: EventTarget | null): boolean =>
    node instanceof Node &&
    (button.current?.contains(node) === true || list.current?.contains(node) === true);
  const open = (at: number, key?: string): void => {
    const anchor = button.current;
    if (anchor === null) return;
    const labels = options.map((option) => option.label);
    const typed = key !== undefined && key.length === 1 && key !== ' ' ? key : '';
    let index = Math.max(current, 0);
    if (key === 'Home') index = 0;
    if (key === 'End') index = options.length - 1;
    if (typed !== '') {
      const found = typedIndex(labels, current, typed);
      if (found !== -1) index = found;
    }
    setOpening({ anchor, index, typed, at });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        role="combobox"
        className="select"
        id={id}
        data-testid={testId}
        data-value={value}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={opening !== null}
        aria-controls={opening === null ? undefined : listId}
        onClick={(event) => (opening === null ? open(event.timeStamp) : setOpening(null))}
        onKeyDown={(event) => {
          if (!opensList(event)) return;
          // Not the window's: a letter here finds an option, not a tool.
          event.preventDefault();
          event.stopPropagation();
          open(event.timeStamp, event.key);
        }}
        onFocus={(event) => {
          if (!within(event.relatedTarget)) onFocus?.();
        }}
        onBlur={(event) => {
          if (!within(event.relatedTarget)) onBlur?.();
        }}
      >
        <span className="select-value">
          <span lang={shown?.lang}>{shown?.label}</span>
          {/* Unseen and unread: they make the button as wide as its widest choice. */}
          {options.map((option) => (
            <span key={option.value} className="select-sizer" aria-hidden="true">
              {option.label}
            </span>
          ))}
        </span>
        <Icon of="chevron-down" size={12} />
      </button>
      {opening !== null && (
        <SelectList
          ref={list}
          id={listId}
          label={label}
          testId={testId === undefined ? undefined : `${testId}-list`}
          options={options}
          value={value}
          opening={opening}
          onPoint={onPoint}
          onChoose={(chosen) => {
            button.current?.focus();
            setOpening(null);
            if (chosen !== value) onChange(chosen);
          }}
          onDismiss={() => {
            // From the button, a press then takes the focus where it lands,
            // and the button's blur is heard; a list unmounted under the focus
            // says nothing.
            button.current?.focus();
            setOpening(null);
          }}
          onLeave={(to) => {
            if (within(to)) return;
            onBlur?.();
            if (to !== null) setOpening(null);
          }}
        />
      )}
    </>
  );
}

/** The open list: its options, the keys that move through them, and what closes it. */
function SelectList<V extends string>({
  ref,
  id,
  label,
  testId,
  options,
  value,
  opening,
  onPoint,
  onChoose,
  onDismiss,
  onLeave,
}: {
  ref: React.RefObject<HTMLDivElement | null>;
  id: string;
  label: string;
  testId: string | undefined;
  options: readonly SelectOption<V>[];
  value: V;
  opening: Opening;
  onPoint: ((value: V | null) => void) | undefined;
  onChoose: (value: V) => void;
  onDismiss: () => void;
  /** Focus left the list, for `to`, or for nothing. */
  onLeave: (to: EventTarget | null) => void;
}) {
  const { anchor } = opening;
  const [place, setPlace] = useState<CSSProperties>({ left: 0, top: 0 });
  const [home] = useState(() => anchor.closest(HOMES) ?? document.body);
  const typing = useRef({ text: opening.typed, at: opening.at });
  const dismiss = useRef(onDismiss);
  useLayoutEffect(() => {
    dismiss.current = onDismiss;
  });
  const point = useRef(onPoint);
  useLayoutEffect(() => {
    point.current = onPoint;
  });
  const items = (): HTMLElement[] => [
    ...(ref.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
  ];

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (box === undefined) return;
    setPlace(
      placeList(anchor.getBoundingClientRect(), box, {
        width: window.innerWidth,
        height: window.innerHeight,
      }),
    );
  }, [anchor, ref]);

  useEffect(() => {
    items()[opening.index]?.focus();
    const away = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (!anchor.contains(target) && !ref.current?.contains(target)) dismiss.current();
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dismiss.current();
    };
    // Fixed to the window, it would be left behind by a button that moves. Not
    // for the scroll that brought the button into view as it was pressed,
    // which is heard only after the list is open.
    const stood = anchor.getBoundingClientRect();
    const scrolled = (): void => {
      const now = anchor.getBoundingClientRect();
      if (now.left !== stood.left || now.top !== stood.top) dismiss.current();
    };
    const resized = (): void => dismiss.current();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape, true);
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', resized);
      point.current?.(null);
    };
    // Once, as it opens: afterwards the focus is the maker's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (option: SelectOption<V>): void => {
    if (option.disabled !== true) onChoose(option.value);
  };

  return createPortal(
    <div
      ref={ref}
      id={id}
      className="menu select-list"
      style={place}
      role="listbox"
      aria-label={label}
      data-testid={testId}
      onContextMenu={(event) => event.preventDefault()}
      onBlur={(event) => onLeave(event.relatedTarget)}
      onKeyDown={(event) => {
        // Keys in the list are the list's: none reaches the window or a dialog.
        event.stopPropagation();
        const all = items();
        const at = all.indexOf(document.activeElement as HTMLElement);
        if (event.key === 'Tab') {
          event.preventDefault();
          onDismiss();
          return;
        }
        // A space is part of a label while one is being typed.
        const typingOn = event.timeStamp - typing.current.at < TYPING_PAUSE_MS;
        if (event.key === 'Enter' || (event.key === ' ' && !typingOn)) {
          event.preventDefault();
          const option = options[at];
          if (option !== undefined) choose(option);
          return;
        }
        let next = focusAfter(event.key, at, all.length);
        if (
          next === -1 &&
          event.key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          const text = (typingOn ? typing.current.text : '') + event.key;
          typing.current = { text, at: event.timeStamp };
          next = typedIndex(
            options.map((option) => option.label),
            at,
            text,
          );
          event.preventDefault();
        }
        if (next === -1) return;
        event.preventDefault();
        all[next]?.focus();
      }}
    >
      {options.map((option) => (
        <div
          key={option.value}
          role="option"
          className="menu-item select-option"
          tabIndex={-1}
          lang={option.lang}
          data-value={option.value}
          aria-selected={option.value === value}
          aria-disabled={option.disabled === true || undefined}
          onClick={() => choose(option)}
          onFocus={() => point.current?.(option.value)}
          onPointerEnter={() => point.current?.(option.value)}
        >
          <span className="select-check">
            {option.value === value && <Icon of="check" size={12} />}
          </span>
          {option.label}
        </div>
      ))}
    </div>,
    home,
  );
}
