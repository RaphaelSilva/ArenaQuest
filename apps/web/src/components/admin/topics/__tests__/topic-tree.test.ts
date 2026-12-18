import { describe, expect, it } from 'vitest';
import type { TopicNode } from '@web/lib/admin-topics-api';
import {
  ancestorsOf,
  buildTree,
  childrenOf,
  descendantIdsOf,
  moveTargets,
  siblingsOf,
} from '../topic-tree';

function topic(id: string, parentId: string | null, order: number, extra: Partial<TopicNode> = {}): TopicNode {
  return {
    id,
    parentId,
    title: id.toUpperCase(),
    content: '',
    status: 'published',
    visibility: 'restricted',
    archived: false,
    order,
    estimatedMinutes: 0,
    tags: [],
    prerequisiteIds: [],
    ...extra,
  };
}

/**
 * root-a ─ kata ─ heian        (three levels)
 *        └ kihon
 * root-b ─ old (archived) ─ old-child
 * lost   (parent `gone` is not in the list)
 *
 * Listed out of order on purpose: every helper sorts by `order`.
 */
const NODES: TopicNode[] = [
  topic('lost', 'gone', 5),
  topic('root-b', null, 2),
  topic('kihon', 'root-a', 2),
  topic('heian', 'kata', 1),
  topic('root-a', null, 1),
  topic('kata', 'root-a', 1),
  topic('old-child', 'old', 9),
  topic('old', 'root-b', 1, { archived: true, status: 'archived' }),
];

const ids = (list: readonly { id: string }[]) => list.map((n) => n.id);

describe('buildTree', () => {
  it('nests three levels with siblings in order', () => {
    const tree = buildTree(NODES);
    expect(ids(tree)).toEqual(['root-a', 'root-b', 'lost']);
    expect(ids(tree[0].children)).toEqual(['kata', 'kihon']);
    expect(ids(tree[0].children[0].children)).toEqual(['heian']);
  });

  it('treats a topic whose parent is missing as a root', () => {
    expect(ids(buildTree([topic('lost', 'gone', 0)]))).toEqual(['lost']);
  });

  it('keeps an archived branch in place', () => {
    const rootB = buildTree(NODES).find((n) => n.id === 'root-b');
    expect(ids(rootB?.children ?? [])).toEqual(['old']);
    expect(ids(rootB?.children[0].children ?? [])).toEqual(['old-child']);
  });

  it('does not mutate its input', () => {
    const before = JSON.stringify(NODES);
    buildTree(NODES);
    expect(JSON.stringify(NODES)).toBe(before);
  });
});

describe('ancestorsOf', () => {
  it('lists root → parent across three levels', () => {
    expect(ids(ancestorsOf(NODES, 'heian'))).toEqual(['root-a', 'kata']);
  });

  it('is empty for a root, an orphan and an unknown id', () => {
    expect(ancestorsOf(NODES, 'root-a')).toEqual([]);
    expect(ancestorsOf(NODES, 'lost')).toEqual([]);
    expect(ancestorsOf(NODES, 'nope')).toEqual([]);
  });

  it('walks through an archived parent', () => {
    expect(ids(ancestorsOf(NODES, 'old-child'))).toEqual(['root-b', 'old']);
  });

  it('stops on a parent cycle instead of looping', () => {
    const cycle = [topic('a', 'b', 0), topic('b', 'a', 0)];
    expect(ids(ancestorsOf(cycle, 'a'))).toEqual(['b']);
  });
});

describe('childrenOf', () => {
  it('lists the direct children in order', () => {
    expect(ids(childrenOf(NODES, 'root-a'))).toEqual(['kata', 'kihon']);
    expect(childrenOf(NODES, 'heian')).toEqual([]);
  });

  it('lists the roots for `null`, the orphan included', () => {
    expect(ids(childrenOf(NODES, null))).toEqual(['root-a', 'root-b', 'lost']);
  });

  it('includes an archived child', () => {
    expect(ids(childrenOf(NODES, 'root-b'))).toEqual(['old']);
  });
});

describe('siblingsOf', () => {
  it('lists the topics under the same parent in order, itself included', () => {
    expect(ids(siblingsOf(NODES, 'kihon'))).toEqual(['kata', 'kihon']);
  });

  it('puts an orphan among the roots', () => {
    expect(ids(siblingsOf(NODES, 'lost'))).toEqual(['root-a', 'root-b', 'lost']);
    expect(ids(siblingsOf(NODES, 'root-b'))).toEqual(['root-a', 'root-b', 'lost']);
  });

  it('is empty for an unknown id', () => {
    expect(siblingsOf(NODES, 'nope')).toEqual([]);
  });
});

describe('descendantIdsOf', () => {
  it('walks every level depth-first in sibling order', () => {
    expect(descendantIdsOf(NODES, 'root-a')).toEqual(['kata', 'heian', 'kihon']);
  });

  it('includes an archived branch', () => {
    expect(descendantIdsOf(NODES, 'root-b')).toEqual(['old', 'old-child']);
  });

  it('is empty for a leaf and an unknown id', () => {
    expect(descendantIdsOf(NODES, 'heian')).toEqual([]);
    expect(descendantIdsOf(NODES, 'nope')).toEqual([]);
  });
});

describe('moveTargets', () => {
  it('lists live topics depth-first with their depth; an archived parent promotes its child to a root', () => {
    expect(moveTargets(NODES)).toEqual([
      { id: 'root-a', title: 'ROOT-A', depth: 0 },
      { id: 'kata', title: 'KATA', depth: 1 },
      { id: 'heian', title: 'HEIAN', depth: 2 },
      { id: 'kihon', title: 'KIHON', depth: 1 },
      { id: 'root-b', title: 'ROOT-B', depth: 0 },
      { id: 'lost', title: 'LOST', depth: 0 },
      { id: 'old-child', title: 'OLD-CHILD', depth: 0 },
    ]);
  });

  it('drops an excluded id but keeps walking its children', () => {
    expect(ids(moveTargets(NODES, { exclude: ['root-a'] }))).toEqual([
      'kata', 'heian', 'kihon', 'root-b', 'lost', 'old-child',
    ]);
  });

  it('drops a whole branch when given the topic and its descendants', () => {
    const exclude = ['root-a', ...descendantIdsOf(NODES, 'root-a')];
    expect(ids(moveTargets(NODES, { exclude }))).toEqual(['root-b', 'lost', 'old-child']);
  });

  it('breaks an order tie by title', () => {
    const tied = [topic('b', null, 1), topic('a', null, 1)];
    expect(ids(moveTargets(tied))).toEqual(['a', 'b']);
  });
});
