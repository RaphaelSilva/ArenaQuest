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
