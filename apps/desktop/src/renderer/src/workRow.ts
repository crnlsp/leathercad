/**
 * What each part of row 3, the tool row (MS.5), adds to the row's width, in CSS
 * pixels, its spacing included: so the parts shown sum to the row they make.
 *
 * `frame` is what the row always holds — its own padding and the gap after the
 * options; `drawAs` is the "Draw as" before the choices; `choices` the well
 * they stand in; and `allKeys` the "? all keys" at the right. With no Draw as —
 * a tool that draws nothing, or the Sheets view — its two are 0.
 */
export type WorkRowWidths = {
  readonly frame: number;
  readonly drawAs: number;
  readonly choices: number;
  readonly allKeys: number;
};

/** What row 3 shows: "? all keys", and the choices as chips or the select. */
export type WorkRowFit = {
  readonly allKeys: boolean;
  readonly choices: 'chips' | 'select';
};

/**
 * What row 3 keeps in the room it has (the spec's *Narrow windows*). It gives
 * way in a fixed order: "? all keys" first — the ? corner still lists every
 * key — and only when the choices themselves do not fit do they become the
 * select the app already has.
 *
 * The second step is taken only when the first was not enough, and a step is
 * never undone by the room it frees: once "? all keys" has gone it stays gone,
 * though the select is narrower than the chips. So, as the window narrows, the
 * row only ever loses things, always in this order, and a wider window gives
 * them back in reverse. A part is whole or absent, never cut.
 *
 * In the style of `fitHints`: widths measured as drawn, rounded out by the
 * caller; the edge itself is room enough.
 */
export function fitWorkRow(widths: WorkRowWidths, room: number): WorkRowFit {
  const chips = widths.frame + widths.drawAs + widths.choices;
  return {
    allKeys: chips + widths.allKeys <= room,
    choices: chips <= room ? 'chips' : 'select',
  };
}
