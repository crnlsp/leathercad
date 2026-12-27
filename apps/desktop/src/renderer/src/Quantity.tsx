/**
 * A reading's number and its unit, as the translator wrote them — `581.42 mm`,
 * `189.79 cm²` — with the unit quieter, as a field's is: the number is what is
 * read. The unit is what follows the last space, in every language.
 */
export function Quantity({ of }: { of: string }) {
  const [, number, space, unit] = /^(.*)(\s)(\S+)$/s.exec(of) ?? [];
  return number === undefined ? (
    of
  ) : (
    <>
      {number}
      {space}
      <span className="readout-unit">{unit}</span>
    </>
  );
}
