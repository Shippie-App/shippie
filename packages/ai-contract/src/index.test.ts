import { describe, expect, test } from 'bun:test';
import {
  EDGE_TASKS,
  LOCAL_TASKS,
  isEdgeTask,
  isLocalTask,
  listLocalTasks,
  unavailableEdgeProvider,
  type AiTask,
} from './index';

describe('task partitioning', () => {
  test('local and edge task sets are disjoint and cover the full AiTask union', () => {
    const all: AiTask[] = [
      'classify',
      'embed',
      'sentiment',
      'moderate',
      'vision',
      'summarise',
      'generate',
      'translate',
    ];
    const union = new Set<string>([...LOCAL_TASKS, ...EDGE_TASKS]);
    // No overlap.
    for (const t of LOCAL_TASKS) expect(EDGE_TASKS).not.toContain(t as never);
    // Exact cover — every AiTask is classified, nothing extra.
    expect(union.size).toBe(all.length);
    for (const t of all) expect(union.has(t)).toBe(true);
  });

  test('isLocalTask / isEdgeTask classify correctly and reject unknowns', () => {
    expect(isLocalTask('embed')).toBe(true);
    expect(isLocalTask('summarise')).toBe(false);
    expect(isEdgeTask('summarise')).toBe(true);
    expect(isEdgeTask('embed')).toBe(false);
    expect(isLocalTask('nonsense')).toBe(false);
    expect(isEdgeTask('nonsense')).toBe(false);
  });

  test('every task is exactly one of local or edge', () => {
    for (const t of [...LOCAL_TASKS, ...EDGE_TASKS]) {
      expect(isLocalTask(t) !== isEdgeTask(t)).toBe(true);
    }
  });

  test('listLocalTasks returns a copy, not the backing array', () => {
    const a = listLocalTasks();
    const b = listLocalTasks();
    expect(a).toEqual([...LOCAL_TASKS]);
    expect(a).not.toBe(b);
  });
});

describe('unavailableEdgeProvider', () => {
  test('resolves unavailable for any task without throwing', async () => {
    for (const task of ['generate', 'summarise', 'translate', 'embed'] as AiTask[]) {
      const result = await unavailableEdgeProvider.run({ task, input: 'x' });
      expect(result).toEqual({ task, output: null, source: 'unavailable' });
    }
  });
});
