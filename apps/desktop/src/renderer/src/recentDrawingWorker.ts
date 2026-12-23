import { drawRecent } from './recentDrawing.js';

/** Loading and drawing a recent project, off the window's thread (U.34). */
self.addEventListener('message', (event: MessageEvent<Uint8Array>) => {
  // As the `.lcp` writer's worker: only the page that started it is heard.
  if (event.origin !== '' && event.origin !== self.location.origin) return;
  self.postMessage(drawRecent(event.data));
});
