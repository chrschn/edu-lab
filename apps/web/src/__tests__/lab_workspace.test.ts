// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { afterEach, describe, expect, it } from 'vitest';
import { getLabWorkspace, setLabWorkspace, withLabWorkspace } from '../blockly/lab_workspace.js';

afterEach(() => {
  getLabWorkspace()?.dispose();
  setLabWorkspace(null);
});

describe('lab workspace', () => {
  it('runs actions at once while mounted, and otherwise once it is mounted again', () => {
    const seen: string[] = [];
    withLabWorkspace((ws) => seen.push(`first ${ws.id}`));
    withLabWorkspace((ws) => seen.push(`second ${ws.id}`));
    expect(seen).toEqual([]);

    const div = document.createElement('div');
    document.body.append(div);
    const ws = Blockly.inject(div, {});
    setLabWorkspace(ws);
    expect(seen).toEqual([`first ${ws.id}`, `second ${ws.id}`]);

    withLabWorkspace(() => seen.push('now'));
    expect(seen).toHaveLength(3);
    // Queued actions run only once.
    setLabWorkspace(ws);
    expect(seen).toHaveLength(3);
  });
});
