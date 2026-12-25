import { describe, expect, it } from 'vitest';

import { bounded } from './bounded.js';

const after = <T>(ms: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
const never = () => new Promise<never>(() => undefined);

describe('bounded', () => {
  it('answers with what the task returns', async () => {
    const run = bounded(2, 100);
    await expect(run(() => Promise.resolve(7))).resolves.toBe(7);
  });

  it('answers null for a task that fails, and never rejects', async () => {
    const run = bounded(2, 100);
    await expect(run(() => Promise.reject(new Error('gone')))).resolves.toBeNull();
    await expect(
      run(() => {
        throw new Error('at once');
      }),
    ).resolves.toBeNull();
  });

  it('answers null for a task that takes too long', async () => {
    const run = bounded(2, 20);
    await expect(run(never)).resolves.toBeNull();
  });

  it('runs no more than its limit at once, stuck ones included', async () => {
    const run = bounded(2, 20);
    let started = 0;
    const stuck = () => {
      started += 1;
      return never();
    };
    const answers = await Promise.all([run(stuck), run(stuck), run(stuck), run(stuck)]);
    expect(answers).toEqual([null, null, null, null]);
    // The other two gave up waiting and are never started, then or later.
    expect(started).toBe(2);
  });

  it('starts a waiting task when a slot comes free', async () => {
    const run = bounded(1, 200);
    await expect(
      Promise.all([run(() => after(10, 'a')), run(() => after(10, 'b'))]),
    ).resolves.toEqual(['a', 'b']);
  });

  it('keeps one slot working while another is stuck', async () => {
    const run = bounded(2, 30);
    void run(never);
    await expect(run(() => Promise.resolve('b'))).resolves.toBe('b');
    await expect(run(() => Promise.resolve('c'))).resolves.toBe('c');
  });
});
