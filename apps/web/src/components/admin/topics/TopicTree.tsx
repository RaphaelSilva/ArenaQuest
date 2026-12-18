'use client';

import React, { useRef, useState } from 'react';
import { Spinner } from '@web/components/spinner';
import { useApiClient } from '@web/context/auth-context';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import type { ShowToast } from './Toast';
import { TopicTreeRow } from './TopicTreeRow';
import { buildTree, type TreeNode } from './topic-tree';
import { useTopicMove } from './use-topic-move';

type TopicTreeProps = {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAddChild: (parentId: string) => void;
  onArchive: (node: TopicNode) => void;
  showToast: ShowToast;
};

/** The tree pane's content: load error, spinner, empty state or the expandable rows. */
export function TopicTree({ selectedId, onSelect, onAddChild, onArchive, showToast }: TopicTreeProps) {
  const client = useApiClient();
  const { loading, error, refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const move = useTopicMove(showToast);
  const { activeNodes } = move;

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Inline title editing
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleTitleClick(e: React.MouseEvent, nodeId: string) {
    const now = Date.now();
    const last = lastTapRef.current;

    if (last && last.id === nodeId && now - last.time < 300) {
      // Double tap detected - enter edit mode
      e.stopPropagation();
      lastTapRef.current = null;
      setInlineEditId(nodeId);
      const node = activeNodes.find((n) => n.id === nodeId);
      if (node) setInlineTitle(node.title);
    } else {
      // First tap or single click - just record the tap, let propagation select the node
      lastTapRef.current = { id: nodeId, time: now };
      // Clear the tap history after 300ms if no second tap comes
      setTimeout(() => {
        if (lastTapRef.current && lastTapRef.current.id === nodeId && lastTapRef.current.time === now) {
          lastTapRef.current = null;
        }
      }, 300);
    }
  }

  async function handleInlineSave(id: string, title: string) {
    if (!title.trim()) { setInlineEditId(null); return; }
    try {
      await client.adminTopics.update(id, { title: title.trim() });
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : d.toast.failedRename, 'error');
    } finally {
      setInlineEditId(null);
    }
  }

  function renderNodes(treeNodes: TreeNode[], depth = 0): React.ReactNode {
    return treeNodes.map((node) => {
      const isExpanded = expandedIds.has(node.id);

      return (
        <div key={node.id}>
          <TopicTreeRow
            node={node}
            depth={depth}
            isSelected={selectedId === node.id}
            isExpanded={isExpanded}
            inlineTitle={inlineEditId === node.id ? inlineTitle : null}
            onInlineTitleChange={setInlineTitle}
            onInlineSave={() => handleInlineSave(node.id, inlineTitle)}
            onInlineCancel={() => setInlineEditId(null)}
            onInlineStart={() => {
              setInlineEditId(node.id);
              setInlineTitle(node.title);
            }}
            onTitleClick={(e) => handleTitleClick(e, node.id)}
            onSelect={() => onSelect(node.id)}
            onToggleExpand={() => toggleExpand(node.id)}
            onAddChild={() => onAddChild(node.id)}
            onArchive={() => onArchive(node)}
            move={move}
          />

          {/* Children (if expanded) */}
          {isExpanded && node.children.length > 0 && renderNodes(node.children, depth + 1)}
        </div>
      );
    });
  }

  const tree = buildTree(activeNodes);

  return (
    <>
      {error && (
        <p role="alert" className="mb-2 text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner className="h-6 w-6 text-zinc-400" />
        </div>
      ) : tree.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-400">
          {d.empty}
        </p>
      ) : (
        <div>{renderNodes(tree)}</div>
      )}
    </>
  );
}
