import { useState } from 'react';

/**
 * A value that holds still while `settled` is false: what a gesture passes
 * through is neither said nor worked out, on each of its moves, for something
 * that cannot be used before it is over.
 */
export function useSettled<T>(value: T, settled: boolean): T {
  const [shown, setShown] = useState(value);
  if (settled && shown !== value) setShown(value);
  return settled ? value : shown;
}
