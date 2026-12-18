import type { TopicNode } from '@web/lib/admin-topics-api';

/**
 * Finding a topic by name in the list `GET /admin/topics` already returned.
 * Pure: no React, no client, no request per keystroke. The one matching rule
 * of the backoffice — *Trocar de tópico*, the prerequisites picker and the
 * start screen's search all read it.
 */

/** The fields the search reads; the admin `TopicNode` satisfies it. */
export type SearchableTopic = Pick<TopicNode, 'id' | 'parentId' | 'title' | 'order'> & {
  tags?: readonly { name: string }[];
};

/** A match: the topic and the titles of its ancestors, root first. */
export type TopicSearchResult<T extends SearchableTopic = TopicNode> = {
  topic: T;
  /** Root → parent. Empty for a root or an orphan; an untitled ancestor is `''`. */
  path: string[];
};

const COMBINING_MARKS = /[̀-ͯ]/g;

/**
 * The form two texts are compared in: lower case, diacritics folded (macrons
 * included, so `Chūdan` is `chudan` and `Jō` is `jo`), whitespace runs
 * squeezed and the ends trimmed.
 */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every topic in tree order (siblings by `order`, then title); an orphan is a root. */
function inTreeOrder<T extends SearchableTopic>(topics: readonly T[]): T[] {
  const ids = new Set(topics.map((topic) => topic.id));
  const children = new Map<string | null, T[]>();
  for (const topic of topics) {
    const parent = topic.parentId !== null && ids.has(topic.parentId) ? topic.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(topic);
    children.set(parent, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

  const out: T[] = [];
  const visited = new Set<string>();
  const walk = (parent: string | null) => {
    for (const topic of children.get(parent) ?? []) {
      if (visited.has(topic.id)) continue;
      visited.add(topic.id);
      out.push(topic);
      walk(topic.id);
    }
  };
  walk(null);
  // A parent cycle hangs from no root: list its topics rather than drop them.
  for (const topic of topics) if (!visited.has(topic.id)) out.push(topic);
  return out;
}

function pathOf<T extends SearchableTopic>(byId: ReadonlyMap<string, T>, topic: T): string[] {
  const path: string[] = [];
  const seen = new Set<string>([topic.id]);
  let current = topic;
  while (current.parentId !== null && !seen.has(current.parentId)) {
    const parent = byId.get(current.parentId);
    if (!parent) break;
    seen.add(parent.id);
    path.unshift(parent.title);
    current = parent;
  }
  return path;
}

/**
 * The topics whose title or one of whose tag names contains `query`, ignoring
 * case and accents, in tree order and each with its path. An empty query
 * lists every topic. Ids in `exclude` are never returned, but still name the
 * path of their descendants. Archived topics are returned like any other —
 * the caller marks them.
 */
export function searchTopics<T extends SearchableTopic>(
  topics: readonly T[],
  query: string,
  options: { exclude?: Iterable<string> } = {},
): TopicSearchResult<T>[] {
  const exclude = new Set(options.exclude ?? []);
  const needle = normalizeSearch(query);
  const byId = new Map(topics.map((topic) => [topic.id, topic]));

  return inTreeOrder(topics)
    .filter((topic) => {
      if (exclude.has(topic.id)) return false;
      if (!needle) return true;
      if (normalizeSearch(topic.title).includes(needle)) return true;
      return (topic.tags ?? []).some((tag) => normalizeSearch(tag.name).includes(needle));
    })
    .map((topic) => ({ topic, path: pathOf(byId, topic) }));
}
