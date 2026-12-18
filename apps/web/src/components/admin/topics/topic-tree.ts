import type { TopicNode } from '@web/lib/admin-topics-api';

/**
 * Tree maths for the admin topics backoffice. Pure: no React, no client. Every
 * helper takes the flat list `GET /admin/topics` returns and treats a topic
 * whose parent is missing from that list as a root, so nothing is dropped.
 */

export type TreeNode = TopicNode & { children: TreeNode[] };

/** The fields the helpers read; the admin `TopicNode` satisfies it. */
export type TreeTopic = Pick<TopicNode, 'id' | 'parentId' | 'title' | 'order' | 'archived' | 'status'>;

/** One destination in a move picker, in tree order, with its depth for the indent. */
export type MoveTarget = { id: string; title: string; depth: number };

type Linked = Pick<TopicNode, 'id' | 'parentId' | 'order'>;

/** The parent id a topic effectively hangs from: `null` for a root or an orphan. */
function effectiveParentId(topic: Linked, ids: ReadonlySet<string>): string | null {
  return topic.parentId !== null && ids.has(topic.parentId) ? topic.parentId : null;
}

/** The nested tree, siblings sorted by `order`. An orphan becomes a root. */
export function buildTree(nodes: readonly TopicNode[]): TreeNode[] {
  const byId = new Map<string, TreeNode>(
    nodes.map((n) => [n.id, { ...n, children: [] }]),
  );
  const roots: TreeNode[] = [];
  for (const node of byId.values()) {
    if (node.parentId === null) {
      roots.push(node);
    } else {
      const parent = byId.get(node.parentId);
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
  }
  function sortChildren(list: TreeNode[]): void {
    list.sort((a, b) => a.order - b.order);
    for (const n of list) sortChildren(n.children);
  }
  sortChildren(roots);
  return roots;
}

/** Root → parent of `id` (the topic itself excluded). Empty for a root, an orphan or an unknown id. */
export function ancestorsOf<T extends Linked>(nodes: readonly T[], id: string): T[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const trail: T[] = [];
  const seen = new Set<string>([id]);
  let current = byId.get(id);
  while (current && current.parentId !== null && !seen.has(current.parentId)) {
    const parent = byId.get(current.parentId);
    if (!parent) break;
    seen.add(parent.id);
    trail.unshift(parent);
    current = parent;
  }
  return trail;
}

/** The direct children of `parentId` by `order`; `null` lists the roots, orphans included. */
export function childrenOf<T extends Linked>(nodes: readonly T[], parentId: string | null): T[] {
  const ids = new Set(nodes.map((n) => n.id));
  return nodes
    .filter((n) => effectiveParentId(n, ids) === parentId)
    .sort((a, b) => a.order - b.order);
}

/** The topics sharing `id`'s parent, by `order`, **the topic itself included**. Empty for an unknown id. */
export function siblingsOf<T extends Linked>(nodes: readonly T[], id: string): T[] {
  const self = nodes.find((n) => n.id === id);
  if (!self) return [];
  const ids = new Set(nodes.map((n) => n.id));
  return childrenOf(nodes, effectiveParentId(self, ids));
}

/** Every id below `id`, depth-first in sibling order (the topic itself excluded). */
export function descendantIdsOf(nodes: readonly Linked[], id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  const walk = (parentId: string) => {
    for (const child of nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order)) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      out.push(child.id);
      walk(child.id);
    }
  };
  walk(id);
  return out;
}

/**
 * The live topics in tree order (siblings by `order`, then title), each with
 * its depth. Archived topics are dropped; a topic whose parent is missing or
 * archived becomes a root. Ids in `exclude` are left out of the result while
 * their children are still walked — pass a topic together with
 * `descendantIdsOf` to drop a whole branch.
 */
export function moveTargets(
  topics: readonly TreeTopic[],
  options: { exclude?: Iterable<string> } = {},
): MoveTarget[] {
  const exclude = new Set(options.exclude ?? []);
  const live = topics.filter((topic) => !topic.archived && topic.status !== 'archived');
  const ids = new Set(live.map((topic) => topic.id));
  const children = new Map<string | null, TreeTopic[]>();
  for (const topic of live) {
    const parent = topic.parentId && ids.has(topic.parentId) ? topic.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(topic);
    children.set(parent, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

  const out: MoveTarget[] = [];
  const visited = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const topic of children.get(parent) ?? []) {
      if (visited.has(topic.id)) continue;
      visited.add(topic.id);
      if (!exclude.has(topic.id)) out.push({ id: topic.id, title: topic.title, depth });
      walk(topic.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Where a moved topic lands among the destination's children. */
export type MoveWhere = 'first' | 'last' | { afterId: string } | { beforeId: string };

/** The body of `POST /admin/topics/{id}/move`; `newSortOrder` omitted means last. */
export type MoveRequest = { newParentId: string | null; newSortOrder?: number };

type Placed = Linked & Pick<TopicNode, 'archived' | 'status'>;

const isLive = (topic: Pick<TopicNode, 'archived' | 'status'>) => !topic.archived && topic.status !== 'archived';

/** A parent's children in the order the server's move counts them: `order`, then id. */
function orderedChildren<T extends Linked>(nodes: readonly T[], parentId: string | null): T[] {
  return childrenOf(nodes, parentId).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The live children of `parentId`, in order — the siblings a position is named after. */
export function liveChildrenOf<T extends Placed>(nodes: readonly T[], parentId: string | null): T[] {
  return orderedChildren(nodes, parentId).filter(isLive);
}

/** The parent a topic hangs from in `nodes`: `null` for a root, an orphan or an unknown id. */
export function parentIdOf(nodes: readonly Linked[], id: string): string | null {
  const self = nodes.find((n) => n.id === id);
  return self ? effectiveParentId(self, new Set(nodes.map((n) => n.id))) : null;
}

/**
 * The move contract (RFC 0029, *Current State*), in one place for the dialog,
 * the drag and the up/down actions: `newSortOrder` is the index in the
 * destination's children **with the moved topic taken out**. First is `0`,
 * after a sibling is its index plus one, before a sibling is its index, and
 * last omits the field. The index counts every child the server counts —
 * archived ones included — so the topic lands beside the live sibling named.
 * An anchor that is no longer in the destination falls back to last.
 */
export function movePosition(
  nodes: readonly Linked[],
  topicId: string,
  destParentId: string | null,
  where: MoveWhere,
): MoveRequest {
  if (where === 'last') return { newParentId: destParentId };
  if (where === 'first') return { newParentId: destParentId, newSortOrder: 0 };
  const rest = orderedChildren(nodes, destParentId).filter((n) => n.id !== topicId);
  const after = 'afterId' in where;
  const index = rest.findIndex((n) => n.id === (after ? where.afterId : where.beforeId));
  if (index < 0) return { newParentId: destParentId };
  return { newParentId: destParentId, newSortOrder: after ? index + 1 : index };
}

/**
 * `true` when moving `topicId` to `where` under `destParentId` would leave it
 * where it already is among the **live** siblings — nothing to send.
 */
export function isCurrentPlacement(
  nodes: readonly Placed[],
  topicId: string,
  destParentId: string | null,
  where: MoveWhere,
): boolean {
  if (!nodes.some((n) => n.id === topicId) || parentIdOf(nodes, topicId) !== destParentId) return false;
  const shown = orderedChildren(nodes, destParentId).filter((n) => n.id === topicId || isLive(n));
  const current = shown.findIndex((n) => n.id === topicId);
  const rest = shown.filter((n) => n.id !== topicId);
  if (where === 'first') return current === 0;
  if (where === 'last') return current === rest.length;
  const after = 'afterId' in where;
  const index = rest.findIndex((n) => n.id === (after ? where.afterId : where.beforeId));
  return index >= 0 && current === (after ? index + 1 : index);
}

/** The live siblings just before and after a topic — what *up* and *down* move it past. */
export function liveNeighboursOf<T extends Placed>(
  nodes: readonly T[],
  topicId: string,
): { previous: T | null; next: T | null } {
  const live = liveChildrenOf(nodes, parentIdOf(nodes, topicId));
  const index = live.findIndex((n) => n.id === topicId);
  if (index < 0) return { previous: null, next: null };
  return { previous: live[index - 1] ?? null, next: live[index + 1] ?? null };
}
