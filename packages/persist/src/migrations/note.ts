/**
 * Something a migration had to choose that the maker should know: a fact,
 * which the app words (ADR 0018). Given once, on open — the file saved next
 * has nothing left to choose.
 */
export interface MigrationNote {
  /** A piece's folds said different thicknesses, and it kept the largest (9.1a, E1). */
  readonly kind: 'fold-thickness-differed';
  readonly partId: string;
  readonly partName: string;
  /** What they said, thinnest first. */
  readonly saidMm: readonly number[];
  readonly keptMm: number;
}
