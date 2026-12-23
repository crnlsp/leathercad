import { useCallback, useState } from 'react';

/**
 * Whether any text in an element is cut by its box — those marked `data-cuts`
 * — and the ref that watches it: measured as it is drawn and as it changes size.
 */
export function useCut(): [boolean, (element: HTMLElement | null) => (() => void) | undefined] {
  const [cut, setCut] = useState(false);
  const watch = useCallback((element: HTMLElement | null) => {
    if (element === null) return undefined;
    const observer = new ResizeObserver(() =>
      setCut(
        [...element.querySelectorAll('[data-cuts]')].some(
          (each) => each.scrollWidth > each.clientWidth || each.scrollHeight > each.clientHeight,
        ),
      ),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [cut, watch];
}
