// @vitest-environment jsdom
import { SIM_BACKGROUNDS } from '@edulab/platforms';
import { SimulationScene } from '@edulab/simulator';
import { describe, expect, it } from 'vitest';
import { clientToScenePoint, sceneFitScale } from '../simulation/canvas_renderer.js';
import type { SceneOrientation } from '../simulation/canvas_renderer.js';

/** A canvas of `width` × `height` CSS px at the top left of the page, without a border. */
function canvasOfSize(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'clientWidth', { value: width });
  Object.defineProperty(canvas, 'clientHeight', { value: height });
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
  return canvas;
}

describe('scene orientation', () => {
  const scene = new SimulationScene(SIM_BACKGROUNDS.simple);
  const { width: w, height: h } = scene;

  it.each<[SceneOrientation, number, number]>([
    ['landscape', w, h],
    ['portrait', h, w],
  ])('maps the corners of the scene shown in %s', (orientation, shownW, shownH) => {
    const canvas = canvasOfSize(shownW, shownH);
    const at = (x: number, y: number) => clientToScenePoint(canvas, scene, orientation, x, y);
    const close = (p: { x: number; y: number }, x: number, y: number) => {
      expect(p.x).toBeCloseTo(x);
      expect(p.y).toBeCloseTo(y);
    };
    if (orientation === 'landscape') {
      close(at(0, 0), 0, 0);
      close(at(shownW, shownH), w, h);
    } else {
      // Turned a quarter to the left: the scene's top left corner is at the bottom left
      close(at(0, shownH), 0, 0);
      close(at(0, 0), w, 0);
      close(at(shownW, shownH), 0, h);
    }
  });

  it('shows a wide scene larger in portrait in a tall box only', () => {
    expect(sceneFitScale(300, 600, scene, 'portrait')).toBeGreaterThan(
      sceneFitScale(300, 600, scene, 'landscape'),
    );
    expect(sceneFitScale(600, 300, scene, 'portrait')).toBeLessThan(
      sceneFitScale(600, 300, scene, 'landscape'),
    );
  });
});
