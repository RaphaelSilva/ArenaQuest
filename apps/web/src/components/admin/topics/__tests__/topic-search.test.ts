import { describe, expect, it } from 'vitest';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { normalizeSearch, searchTopics } from '../topic-search';

function topic(id: string, parentId: string | null, title: string, order: number, extra: Partial<TopicNode> = {}): TopicNode {
  return {
    id,
    parentId,
    title,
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

const tag = (name: string) => ({ id: `tag-${name}`, name, slug: name.toLowerCase() });

/**
 * Programa ─ 9º Kyu ─ Chūdan Tsuki   (tag: Soco)
 *          └ 8º Kyu ─ Jō             (tag: Armas, archived)
 * Biblioteca                          (tag: Soco)
 * Perdido   (parent `gone` is not in the list)
 *
 * Listed out of order on purpose: the search answers in tree order.
 */
const NODES: TopicNode[] = [
  topic('lost', 'gone', 'Perdido', 5),
  topic('jo', 'kyu8', 'Jō', 0, { tags: [tag('Armas')], status: 'archived', archived: true }),
  topic('lib', null, 'Biblioteca', 1, { tags: [tag('Soco')] }),
  topic('kyu8', 'prog', '8º Kyu', 1),
  topic('chudan', 'kyu9', 'Chūdan Tsuki', 0, { tags: [tag('Soco')] }),
  topic('prog', null, 'Programa', 0),
  topic('kyu9', 'prog', '9º Kyu', 0),
];

const ids = (query: string, exclude?: string[]) => searchTopics(NODES, query, { exclude }).map((r) => r.topic.id);

describe('normalizeSearch', () => {
  it('folds case, accents and macrons, and squeezes whitespace', () => {
    expect(normalizeSearch('Chūdan')).toBe('chudan');
    expect(normalizeSearch('JŌ')).toBe('jo');
    expect(normalizeSearch('  Pré-Requisitos   de  AÇÃO ')).toBe('pre-requisitos de acao');
    // A decomposed spelling (macOS file names) folds to the same text.
    expect(normalizeSearch('Chūdan')).toBe(normalizeSearch('Chūdan'));
    expect(normalizeSearch('')).toBe('');
  });
});

describe('searchTopics', () => {
  it('lists every topic in tree order for an empty query, an orphan as a root', () => {
    expect(ids('')).toEqual(['prog', 'kyu9', 'chudan', 'kyu8', 'jo', 'lib', 'lost']);
    expect(ids('   ')).toEqual(ids(''));
  });

  it('finds a title by its plain spelling, in any case', () => {
    expect(ids('chudan')).toEqual(['chudan']);
    expect(ids('CHUDAN TSU')).toEqual(['chudan']);
    expect(ids('jo')).toEqual(['jo']);
    expect(ids('Chūdan')).toEqual(['chudan']);
  });

  it('matches part of a title', () => {
    expect(ids('kyu')).toEqual(['kyu9', 'kyu8']);
  });

  it('finds the topics carrying a tag, by the tag name', () => {
    expect(ids('soco')).toEqual(['chudan', 'lib']);
    expect(ids('ARMAS')).toEqual(['jo']);
  });

  it('returns nothing when neither a title nor a tag matches', () => {
    expect(ids('karate')).toEqual([]);
  });

  it('gives each result its path, root first, and an empty one to a root or an orphan', () => {
    const byId = new Map(searchTopics(NODES, '').map((r) => [r.topic.id, r.path]));
    expect(byId.get('chudan')).toEqual(['Programa', '9º Kyu']);
    expect(byId.get('jo')).toEqual(['Programa', '8º Kyu']);
    expect(byId.get('prog')).toEqual([]);
    expect(byId.get('lost')).toEqual([]);
  });

  it('returns archived topics like any other — the caller marks them', () => {
    const [result] = searchTopics(NODES, 'jo');
    expect(result.topic.archived).toBe(true);
  });

  it('never returns an excluded id, and still names it in a descendant path', () => {
    expect(ids('', ['kyu9', 'lib'])).toEqual(['prog', 'chudan', 'kyu8', 'jo', 'lost']);
    expect(searchTopics(NODES, 'chudan', { exclude: ['kyu9'] })[0].path).toEqual(['Programa', '9º Kyu']);
  });

  it('survives a parent cycle without dropping a topic', () => {
    const cycle = [topic('a', 'b', 'A', 0), topic('b', 'a', 'B', 0)];
    const results = searchTopics(cycle, '');
    expect(results.map((r) => r.topic.id).sort()).toEqual(['a', 'b']);
    expect(results.find((r) => r.topic.id === 'a')?.path).toEqual(['B']);
  });
});
