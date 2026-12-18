import { describe, expect, it } from 'vitest';
import type { TopicNode } from '@web/lib/admin-topics-api';
import {
  ancestorsOf,
  buildTree,
  childrenOf,
  descendantIdsOf,
  isCurrentPlacement,
  liveChildrenOf,
  liveNeighboursOf,
  movePosition,
  moveTargets,
  parentIdOf,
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

/**
 * p ─ a, b, c, d   (four live siblings)      q ─ x, y      z (a root with no children)
 * `gone` is an archived child of p that sorts between b and c.
 */
const FOUR = [
  topic('p', null, 0),
  topic('q', null, 1),
  topic('z', null, 2),
  topic('a', 'p', 0),
  topic('b', 'p', 1),
  topic('c', 'p', 2),
  topic('d', 'p', 3),
  topic('x', 'q', 0),
  topic('y', 'q', 1),
];
const WITH_GONE = [
  ...FOUR.map((n) => (n.id === 'c' ? { ...n, order: 3 } : n.id === 'd' ? { ...n, order: 4 } : n)),
  topic('gone', 'p', 2, { status: 'archived', archived: true }),
];

describe('movePosition — the move contract', () => {
  it('moves down inside the same parent: the 2nd of four after the 3rd is position 2', () => {
    expect(movePosition(FOUR, 'b', 'p', { afterId: 'c' })).toEqual({ newParentId: 'p', newSortOrder: 2 });
  });

  it('moves up inside the same parent: before a sibling is that sibling\'s index', () => {
    expect(movePosition(FOUR, 'd', 'p', { beforeId: 'b' })).toEqual({ newParentId: 'p', newSortOrder: 1 });
    expect(movePosition(FOUR, 'c', 'p', { afterId: 'a' })).toEqual({ newParentId: 'p', newSortOrder: 1 });
  });

  it('sends 0 for first and omits the position for last', () => {
    expect(movePosition(FOUR, 'c', 'p', 'first')).toEqual({ newParentId: 'p', newSortOrder: 0 });
    const last = movePosition(FOUR, 'a', 'p', 'last');
    expect(last).toEqual({ newParentId: 'p' });
    expect('newSortOrder' in last).toBe(false);
  });

  it('moves across parents: the destination list never held the topic', () => {
    expect(movePosition(FOUR, 'b', 'q', { afterId: 'x' })).toEqual({ newParentId: 'q', newSortOrder: 1 });
    expect(movePosition(FOUR, 'b', 'q', { afterId: 'y' })).toEqual({ newParentId: 'q', newSortOrder: 2 });
    expect(movePosition(FOUR, 'b', 'z', 'first')).toEqual({ newParentId: 'z', newSortOrder: 0 });
  });

  it('moves to the root with a null parent', () => {
    expect(movePosition(FOUR, 'b', null, 'last')).toEqual({ newParentId: null });
    expect(movePosition(FOUR, 'b', null, { afterId: 'p' })).toEqual({ newParentId: null, newSortOrder: 1 });
  });

  it('counts the archived siblings the server counts, so the topic lands beside the live one named', () => {
    // p: a(0) b(1) gone(2) c(3) d(4) — after c, with a taken out, is index 3.
    expect(movePosition(WITH_GONE, 'a', 'p', { afterId: 'c' })).toEqual({ newParentId: 'p', newSortOrder: 3 });
    expect(movePosition(WITH_GONE, 'd', 'p', { beforeId: 'c' })).toEqual({ newParentId: 'p', newSortOrder: 3 });
  });

  it('falls back to last when the anchor is not in the destination', () => {
    expect(movePosition(FOUR, 'b', 'q', { afterId: 'nope' })).toEqual({ newParentId: 'q' });
  });
});

describe('isCurrentPlacement — nothing to send', () => {
  it('recognises the place a topic already has', () => {
    expect(isCurrentPlacement(FOUR, 'a', 'p', 'first')).toBe(true);
    expect(isCurrentPlacement(FOUR, 'b', 'p', { afterId: 'a' })).toBe(true);
    expect(isCurrentPlacement(FOUR, 'b', 'p', { beforeId: 'c' })).toBe(true);
    expect(isCurrentPlacement(FOUR, 'd', 'p', 'last')).toBe(true);
    expect(isCurrentPlacement(FOUR, 'd', 'p', { afterId: 'c' })).toBe(true);
  });

  it('is false for another position or another parent', () => {
    expect(isCurrentPlacement(FOUR, 'b', 'p', 'first')).toBe(false);
    expect(isCurrentPlacement(FOUR, 'b', 'p', { afterId: 'c' })).toBe(false);
    expect(isCurrentPlacement(FOUR, 'b', 'q', 'last')).toBe(false);
    expect(isCurrentPlacement(FOUR, 'b', null, 'last')).toBe(false);
    expect(isCurrentPlacement(FOUR, 'nope', null, 'last')).toBe(false);
  });

  it('judges by the live siblings: an archived one in between changes nothing', () => {
    expect(isCurrentPlacement(WITH_GONE, 'c', 'p', { afterId: 'b' })).toBe(true);
    expect(isCurrentPlacement(WITH_GONE, 'b', 'p', { beforeId: 'c' })).toBe(true);
  });
});

describe('live siblings', () => {
  it('lists the live children in order and names a topic\'s parent', () => {
    expect(liveChildrenOf(WITH_GONE, 'p').map((n) => n.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(liveChildrenOf(FOUR, null).map((n) => n.id)).toEqual(['p', 'q', 'z']);
    expect(parentIdOf(FOUR, 'b')).toBe('p');
    expect(parentIdOf(FOUR, 'p')).toBeNull();
    expect(parentIdOf([topic('lost', 'missing', 0)], 'lost')).toBeNull();
  });

  it('gives the neighbours up and down move past, skipping archived ones', () => {
    expect(liveNeighboursOf(WITH_GONE, 'b')).toMatchObject({ previous: { id: 'a' }, next: { id: 'c' } });
    expect(liveNeighboursOf(WITH_GONE, 'c')).toMatchObject({ previous: { id: 'b' }, next: { id: 'd' } });
    expect(liveNeighboursOf(FOUR, 'a').previous).toBeNull();
    expect(liveNeighboursOf(FOUR, 'd').next).toBeNull();
    expect(liveNeighboursOf(WITH_GONE, 'gone')).toEqual({ previous: null, next: null });
  });
});
