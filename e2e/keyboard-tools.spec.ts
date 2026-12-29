import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import type { Feature, Project } from '../packages/domain/src/index.js';
import { loadProject } from '../packages/persist/src/index.js';
import { expectFeatures, expectPieces } from './counts.js';
import { readNumber } from './cursorReadout.js';
import { answerSaveWith } from './journeys.js';
import { expectNoViolations, withApp } from './launchApp.js';

/**
 * U.37: every tool of the rail from the keyboard. The arrows move a crosshair,
 * Enter clicks at it. Nothing touches the pointer but the last test, which
 * hands the board back to it.
 */

const board = (window: Page) => window.getByTestId('editor-canvas');

/** The crosshair of one window, walked to places in millimetres. */
class Crosshair {
  private at: { x: number; y: number } | null = null;

  constructor(private readonly window: Page) {}

  /** Where the status bar says a click would land. */
  async landing(): Promise<{ x: number; y: number }> {
    const [x, y] = ((await this.window.getByTestId('cursor-readout').textContent()) ?? '').split(
      ' , ',
    );
    return { x: readNumber(x ?? ''), y: readNumber(y ?? '') };
  }

  /** Walks there in steps of 10 and 1 mm, and waits for the readout to say it. */
  async go(x: number, y: number): Promise<void> {
    if (this.at === null) {
      await this.window.keyboard.press('ArrowRight');
      await expect.poll(async () => Number.isFinite((await this.landing()).x)).toBe(true);
      this.at = await this.landing();
    }
    const walk = async (by: number, more: string, less: string): Promise<void> => {
      const arrow = by > 0 ? more : less;
      const steps = Math.abs(Math.round(by));
      for (let i = 0; i < Math.floor(steps / 10); i++) {
        await this.window.keyboard.press(`Shift+${arrow}`);
      }
      for (let i = 0; i < steps % 10; i++) await this.window.keyboard.press(arrow);
    };
    await walk(x - this.at.x, 'ArrowRight', 'ArrowLeft');
    await walk(y - this.at.y, 'ArrowUp', 'ArrowDown');
    this.at = { x, y };
    await expect.poll(() => this.landing()).toEqual({ x, y });
  }

  /** Walks there and clicks. */
  async click(x: number, y: number, key = 'Enter'): Promise<void> {
    await this.go(x, y);
    await this.window.keyboard.press(key);
  }
}

/** Chooses what is drawn, from its chip, and goes back to the board. */
async function drawAs(window: Page, mode: string): Promise<void> {
  await window.getByTestId(`draw-as-${mode}`).press('Space');
  await board(window).focus();
}

async function saved(app: ElectronApplication, window: Page): Promise<Project> {
  const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'keys.lcp');
  await answerSaveWith(app, file);
  await window.keyboard.press('ControlOrMeta+Shift+S');
  await expect(window.getByTestId('announce-save')).toHaveText('Saved');
  return loadProject(readFileSync(file)).project;
}

const featuresOf = (project: Project): readonly Feature[] =>
  project.parts.flatMap((part) => part.features);

const shapeOf = (feature: Feature | undefined): unknown =>
  feature?.source.kind === 'shape' ? feature.source.shape : undefined;

test('each tool draws or places with the arrows and Enter alone (U.37)', async () => {
  test.slow();
  await withApp(async (window, app) => {
    const crosshair = new Crosshair(window);

    await window.keyboard.press('r');
    await crosshair.click(0, 0);
    await crosshair.click(100, 60);
    await expectPieces(window, 1);

    await window.keyboard.press('c');
    await crosshair.click(150, 30);
    await crosshair.click(170, 30);
    await expectPieces(window, 2);

    // A closed outline, and then one of its corners moved.
    await window.keyboard.press('p');
    await crosshair.click(0, 90);
    await crosshair.click(40, 90);
    await crosshair.click(40, 120);
    await crosshair.click(0, 90);
    await expectPieces(window, 3);
    await window.keyboard.press('n');
    await crosshair.click(40, 120);
    await crosshair.click(40, 135);

    await window.keyboard.press('l');
    await drawAs(window, 'fold');
    await crosshair.click(50, 0);
    await crosshair.click(50, 60);
    await expectFeatures(window, 4);

    await window.keyboard.press('a');
    await drawAs(window, 'marking');
    await crosshair.click(15, 20);
    await crosshair.click(35, 20);
    await crosshair.click(25, 30);
    await expectFeatures(window, 5);

    // An open polyline, finished by Enter again on its last point.
    await window.keyboard.press('p');
    await crosshair.click(65, 45);
    await crosshair.click(75, 45);
    await crosshair.click(85, 50);
    await expectFeatures(window, 5);
    await window.keyboard.press('Enter');
    await expectFeatures(window, 6);

    await window.keyboard.press('h');
    await crosshair.click(70, 20);
    await window.keyboard.press('x');
    await crosshair.click(80, 30);
    await window.keyboard.press('m');
    await crosshair.click(0, 0);
    await crosshair.click(100, 0);
    await expectFeatures(window, 9);
    await window.keyboard.press('g');
    await crosshair.click(20, -20);

    const project = await saved(app, window);
    const [panel, circle, triangle] = project.parts;
    expect(shapeOf(panel?.features[0])).toMatchObject({ type: 'rect', width: 100, height: 60 });
    expect(shapeOf(circle?.features[0])).toMatchObject({
      type: 'circle',
      centre: { x: 150, y: 30 },
      radius: 20,
    });
    const outline = triangle?.features[0]?.source;
    expect(outline?.kind === 'path' && outline.path.closed).toBe(true);
    expect(JSON.stringify(outline)).toContain('135');
    expect(JSON.stringify(outline)).not.toContain('120');
    expect(featuresOf(project).map((feature) => feature.kind)).toEqual(
      expect.arrayContaining(['fold-line', 'marking-line', 'hardware-hole', 'text-label']),
    );
    expect(
      shapeOf(featuresOf(project).find((feature) => feature.kind === 'hardware-hole')),
    ).toMatchObject({ centre: { x: 70, y: 20 } });
    expect(featuresOf(project).filter((feature) => feature.kind === 'measurement')).toHaveLength(1);
    expect(project.guides).toMatchObject([{ origin: { x: 20, y: -20 }, angleRad: 0 }]);
  });
});

test('Rotate and Scale take hold with Enter and let go with Enter (U.37)', async () => {
  await withApp(async (window, app) => {
    const crosshair = new Crosshair(window);
    await window.keyboard.press('r');
    await crosshair.click(0, 0);
    await crosshair.click(100, 60);
    await expectPieces(window, 1);

    // Twice as far from the centre, twice the size.
    await window.keyboard.press('s');
    await crosshair.click(120, 72);
    await crosshair.click(190, 114);

    // From level with the centre to 45° above it; Shift holds the step.
    await window.keyboard.press('t');
    await crosshair.click(200, 30);
    await crosshair.click(200, 180, 'Shift+Enter');

    const shape = shapeOf(featuresOf(await saved(app, window))[0]) as { rotation: number };
    expect(shape).toMatchObject({ width: 200, height: 120 });
    expect(shape.rotation).toBeCloseTo(Math.PI / 4, 6);
  });
});

test('the crosshair is said when it stops, its keys are in the hints, and Esc cancels and leaves (U.37)', async () => {
  await withApp(async (window) => {
    const said = window.getByTestId('move-announcer');
    await window.keyboard.press('v');
    await expect(board(window)).not.toHaveAttribute('aria-description', /./);
    await window.keyboard.press('c');
    await expect(board(window)).toHaveAttribute('aria-description', /Enter clicks at it/);

    const crosshair = new Crosshair(window);
    await crosshair.go(20, 30);
    await expect(said).toHaveText('x 20.0 mm, y 30.0 mm');
    const hint = window.getByTestId('tool-how-to').locator('[data-hint="hints.crosshairClicks"]');
    await expect(hint.locator('kbd')).toHaveText('Enter');
    await window.keyboard.press('Enter');
    await expect(said).toHaveText('Placed at x 20.0 mm, y 30.0 mm');
    await expectNoViolations(window, 'a circle half drawn from the keys');

    await window.keyboard.press('Escape');
    await expect(window.getByTestId('tool-circle')).toHaveAttribute('aria-pressed', 'true');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
    await expect(hint).toHaveCount(0);
    await expect(window.getByTestId('cursor-readout')).toHaveText('— , —');
    await expect(board(window)).not.toHaveAttribute('aria-description', /./);
  });
});

test('a refusal is said where the crosshair is, and a typed size starts there (U.37)', async () => {
  await withApp(async (window, app) => {
    const crosshair = new Crosshair(window);
    await window.keyboard.press('m');
    await crosshair.click(30, 30);
    await expect(window.getByTestId('canvas-notice')).toBeVisible();

    await window.keyboard.press('r');
    await window.keyboard.type('80');
    await window.keyboard.press('Tab');
    await window.keyboard.type('50');
    await window.keyboard.press('Enter');
    await expectPieces(window, 1);

    const [outline] = featuresOf(await saved(app, window));
    expect(shapeOf(outline)).toMatchObject({ width: 80, height: 50, origin: { x: 30, y: 30 } });
  });
});

test('the crosshair comes out where the pointer rests, and goes when the pointer moves (U.37)', async () => {
  await withApp(async (window) => {
    const box = (await board(window).boundingBox())!;
    await window.keyboard.press('c');
    await window.mouse.move(box.x + 300, box.y + 300);
    const readout = window.getByTestId('cursor-readout');
    await expect(readout).not.toHaveText('— , —');
    const rested = readNumber(await readout.textContent());

    await window.keyboard.press('ArrowRight');
    const out = window.getByTestId('tool-how-to').locator('[data-hint="hints.crosshairClicks"]');
    await expect(out).toBeVisible();
    await expect(readout).toHaveText(new RegExp(`^${String(Math.round(rested) + 1)}\\.00 `));
    // A move to where it lies is Chromium's, not the maker's.
    await window.mouse.move(box.x + 300, box.y + 300);
    await expect(out).toBeVisible();

    await window.mouse.move(box.x + 340, box.y + 300);
    await expect(out).toHaveCount(0);
  });
});
