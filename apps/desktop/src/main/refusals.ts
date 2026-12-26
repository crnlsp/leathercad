/** Test support: a call of the main process that the system refuses, though the file is there and whole. */
interface Refusal {
  readonly call: string;
  readonly code: string;
}

/** The refusals to come, each of the next call to its function. */
export const refusals: Refusal[] = [];

/** A module of Node's, for `vi.mock`, whose `calls` are refused while `refusals` says so. */
export function refusing(
  actual: Record<string, (...args: unknown[]) => unknown>,
  calls: readonly string[],
): object {
  const refuse =
    (call: string) =>
    (...args: unknown[]): unknown => {
      const at = refusals.findIndex((each) => each.call === call);
      const [next] = at === -1 ? [] : refusals.splice(at, 1);
      if (next === undefined) return actual[call]!(...args);
      const { code } = next;
      const error = Object.assign(new Error(`${code}: refused, ${call}`), { code });
      if (call.endsWith('Sync')) throw error;
      return Promise.reject(error);
    };
  return { ...actual, ...Object.fromEntries(calls.map((call) => [call, refuse(call)])) };
}
