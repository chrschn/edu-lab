// @vitest-environment jsdom
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import {
  KEY_PORTS_ATTRIBUTE,
  PIN_GROUND_ATTRIBUTE,
  PIN_PORT_ATTRIBUTE,
  prepareRobotViewSvg,
} from '../simulation/robot_view_svg.js';

// jsdom has no CSS.escape; the IDs of the robot views need no escaping.
if (typeof CSS === 'undefined') {
  Object.defineProperty(globalThis, 'CSS', { value: { escape: (value: string) => value } });
}

const ROBOT_VIEWS_DIR = path.resolve(
  import.meta.dirname,
  '../../../../packages/platforms/assets/robot_views',
);

describe('prepareRobotViewSvg', () => {
  it('marks the buttons and the touchable pins of the Calliope mini V3', () => {
    const view = getRequiredPlatformManifest('calliopev3').robotView;
    if (!view) throw new Error('The Calliope mini V3 has no robot view');
    const source = fs.readFileSync(path.join(ROBOT_VIEWS_DIR, view.file), 'utf8');
    const svg = new DOMParser().parseFromString(prepareRobotViewSvg(source, view), 'image/svg+xml');
    const pins = Array.from(svg.querySelectorAll(`[${PIN_PORT_ATTRIBUTE}]`)).map((element) =>
      element.getAttribute(PIN_PORT_ATTRIBUTE),
    );
    expect(pins).toEqual(expect.arrayContaining(['0', '1', '2', '3', 'LOGO']));
    expect(svg.querySelector(`[${KEY_PORTS_ATTRIBUTE}="A,B"]`)).not.toBeNull();
  });

  it('links the pins 0 to 3 of the Calliope mini to its minus pin, but not the logo', () => {
    const view = getRequiredPlatformManifest('calliopev3').robotView;
    if (!view) throw new Error('The Calliope mini V3 has no robot view');
    const source = fs.readFileSync(path.join(ROBOT_VIEWS_DIR, view.file), 'utf8');
    const svg = new DOMParser().parseFromString(prepareRobotViewSvg(source, view), 'image/svg+xml');
    const groundOf = (port: string) =>
      svg.querySelector(`[${PIN_PORT_ATTRIBUTE}="${port}"]`)?.getAttribute(PIN_GROUND_ATTRIBUTE);
    const ground = groundOf('0');
    expect(ground).toBeTruthy();
    expect(svg.querySelector(`#${ground}`)?.classList.contains('edu-robot-view-ground')).toBe(true);
    expect(groundOf('3')).toBe(ground);
    expect(groundOf('LOGO')).toBeNull();
  });

  it('strips scripts, foreignObject, event handlers, and external URLs before inlining', () => {
    const view = getRequiredPlatformManifest('calliopev3').robotView;
    if (!view) throw new Error('The Calliope mini V3 has no robot view');
    const hostile = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" onload="alert(1)">
      <style>@import url("https://evil.example/a.css"); .a { background: url(https://evil.example/x.png); fill: url(#grad); }</style>
      <script>alert(1)</script>
      <foreignObject><iframe src="https://evil.example"></iframe></foreignObject>
      <a xlink:href="javascript:alert(1)" href="https://evil.example" onclick="evil()"><rect id="r" width="5" height="5"/></a>
    </svg>`;
    const output = prepareRobotViewSvg(hostile, view);
    expect(output).not.toMatch(/<script/i);
    expect(output).not.toMatch(/<foreignObject/i);
    expect(output).not.toMatch(/<iframe/i);
    expect(output).not.toMatch(/onload|onclick/i);
    expect(output).not.toMatch(/javascript:/i);
    expect(output).not.toContain('evil.example');
  });
});
