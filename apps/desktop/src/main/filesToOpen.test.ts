import { describe, expect, it } from 'vitest';

import { FilesToOpen } from './filesToOpen.js';

/**
 * Windows starts the app once for each file opened together, so all but the
 * first are handed over while the first one's window loads. Sent to a page
 * that was not listening yet, they were lost without a word (Q55).
 */
describe('projects the system asks the app to open', () => {
  function setup(launch: readonly string[] = []) {
    const sent: string[] = [];
    return { sent, files: new FilesToOpen(launch, (path) => sent.push(path)) };
  }

  it('wait for the window to ask for them, with the launch’s own first', () => {
    const { sent, files } = setup(['/p/First.lcp']);
    files.add('/p/Second.lcp');
    files.add('/p/Third.lcp');
    expect(sent).toEqual([]);
    expect(files.take()).toEqual(['/p/First.lcp', '/p/Second.lcp', '/p/Third.lcp']);
  });

  it('are sent to it once it has asked, and handed over once only', () => {
    const { sent, files } = setup(['/p/First.lcp']);
    files.take();
    files.add('/p/Second.lcp');
    expect(sent).toEqual(['/p/Second.lcp']);
    expect(files.take()).toEqual([]);
  });

  it('wait again once the window has closed or its page crashed, for the next (macOS)', () => {
    const { sent, files } = setup();
    files.take();
    files.pageGone();
    files.add('/p/Later.lcp');
    expect(sent).toEqual([]);
    expect(files.take()).toEqual(['/p/Later.lcp']);
  });
});
