/**
 * The projects the operating system asks the app to open (8.5, 8.11), granted
 * already: those the launch named, then each one handed over later. They wait
 * until the window asks for them, and only then are sent to it, since a page
 * still loading hears nothing: Windows starts the app once for each file opened
 * together, and all but the first arrived before the window could listen.
 */
export class FilesToOpen {
  private waiting: string[];
  private asked = false;

  constructor(
    launch: readonly string[],
    private readonly send: (path: string) => void,
  ) {
    this.waiting = [...launch];
  }

  add(path: string): void {
    if (this.asked) this.send(path);
    else this.waiting.push(path);
  }

  /** What waits, once: from now on the window listens. */
  take(): readonly string[] {
    this.asked = true;
    const files = this.waiting;
    this.waiting = [];
    return files;
  }

  /** Until the next window asks: on macOS the app lives on without one. */
  windowClosed(): void {
    this.asked = false;
  }
}
