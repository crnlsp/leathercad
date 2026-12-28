import { cleanName } from '@leathercad/core';
import { useRef, useState, type Ref } from 'react';

import { intoMenu } from './fieldMenu.js';
import { editOver } from './modalKeys.js';

/**
 * A name kept as typed until Enter or leaving the field; Escape, or a name left
 * blank, puts back what was there. Whitespace is the maker's typo, not a name.
 */
export function NameField({
  label,
  hideLabel = false,
  value,
  placeholder,
  testId,
  inputRef,
  onName,
}: {
  label: string;
  /** Named for a screen reader only, where a column heading says it. */
  hideLabel?: boolean;
  value: string;
  placeholder?: string;
  testId: string;
  inputRef?: Ref<HTMLInputElement>;
  /** `isEntered`: by Enter, which leaves the focus nowhere; otherwise it goes where the maker puts it. */
  onName: (name: string, isEntered: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Read by the blur an Enter causes, which the state would tell the old draft
  // and so name it twice, as in `NumberField`.
  const draftRef = useRef<string | null>(null);
  const updateDraft = (next: string | null): void => {
    draftRef.current = next;
    setDraft(next);
  };
  const commit = (isEntered = false): void => {
    if (draftRef.current === null) return;
    const name = cleanName(draftRef.current).trim();
    updateDraft(null);
    if (name !== '' && name !== value) onName(name, isEntered);
  };
  return (
    <label className="field">
      <span className={hideLabel ? 'visually-hidden' : 'field-label'}>{label}</span>
      <span className="field-input">
        <input
          ref={inputRef}
          type="text"
          data-testid={testId}
          value={draft ?? value}
          placeholder={placeholder}
          onChange={(event) => updateDraft(event.target.value)}
          onBlur={(event) => {
            // The field's own menu is not leaving it (U.20).
            if (!intoMenu(event.relatedTarget)) commit();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit(true);
              editOver(event.currentTarget);
            } else if (event.key === 'Tab') {
              // Before the focus moves, so that it finds the fields a name brings.
              commit();
            } else if (event.key === 'Escape') {
              // Escape leaves the name, not the dialog or the tool around it.
              event.stopPropagation();
              updateDraft(null);
              editOver(event.currentTarget);
            }
          }}
        />
      </span>
    </label>
  );
}
