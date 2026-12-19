import type { TopicNode } from '@web/lib/admin-topics-api';
import { topic } from '../../__tests__/fixtures';

/**
 * Programa ─ A, B, C, D (four live children; B has the child B1) plus the
 * archived Antigo, which sorts last; Biblioteca ─ Livros; and an archived
 * root. The moves under test start from this list.
 */
export const P = topic('p', null, 'Programa', { order: 0 });
export const Q = topic('q', null, 'Biblioteca', { order: 1 });
export const A = topic('a', 'p', 'A', { order: 0 });
export const B = topic('b', 'p', 'B', { order: 1 });
export const C = topic('c', 'p', 'C', { order: 2 });
export const D = topic('d', 'p', 'D', { order: 3 });
export const B1 = topic('b1', 'b', 'B1', { order: 0 });
export const BOOKS = topic('x', 'q', 'Livros', { order: 0 });
export const OLD = topic('old', 'p', 'Antigo', { order: 9, status: 'archived', archived: true });
export const OLD_ROOT = topic('oldroot', null, 'Acervo antigo', { order: 2, status: 'archived', archived: true });

export const MOVE_NODES: TopicNode[] = [P, Q, A, B, C, D, B1, BOOKS, OLD, OLD_ROOT];

/** `MOVE_NODES` with Programa's live children renumbered in the given order. */
export function withOrder(ids: readonly string[]): TopicNode[] {
  return MOVE_NODES.map((n) => (ids.includes(n.id) ? { ...n, order: ids.indexOf(n.id) } : n));
}
