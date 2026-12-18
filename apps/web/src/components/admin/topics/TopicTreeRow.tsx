'use client';

import React from 'react';
import Link from 'next/link';
import { Badge } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import { adminTopicHref } from './AdminTopicTabs';
import { STATUS_BADGE_MAP } from './topic-status-badge';
import type { TreeNode } from './topic-tree';
import type { TopicMove } from './use-topic-move';

type TopicTreeRowProps = {
  node: TreeNode;
  depth: number;
  isSelected: boolean;
  isExpanded: boolean;
  /** The title being typed while this row is renamed inline; `null` when it is not. */
  inlineTitle: string | null;
  onInlineTitleChange: (title: string) => void;
  onInlineSave: () => void;
  onInlineCancel: () => void;
  onInlineStart: () => void;
  onTitleClick: (e: React.MouseEvent) => void;
  onSelect: () => void;
  onToggleExpand: () => void;
  onAddChild: () => void;
  onArchive: () => void;
  move: TopicMove;
};

/** One row of the tree: toggle, drag handle, title (or its inline editor), status and row actions. */
export function TopicTreeRow({
  node, depth, isSelected, isExpanded, inlineTitle,
  onInlineTitleChange, onInlineSave, onInlineCancel, onInlineStart,
  onTitleClick, onSelect, onToggleExpand, onAddChild, onArchive, move,
}: TopicTreeRowProps) {
  const dict = useDict();
  const d = dict.admin.topics;
  const { dropTarget, movingNodeId, targetParentId } = move;
  const isDropTarget = dropTarget?.id === node.id;

  let dropIndicatorClass = '';
  if (isDropTarget) {
    if (dropTarget.position === 'child') dropIndicatorClass = 'ring-2 ring-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10';
    else if (dropTarget.position === 'before') dropIndicatorClass = 'before:absolute before:-top-px before:left-0 before:right-0 before:h-0.5 before:bg-indigo-500 before:z-10 relative';
    else dropIndicatorClass = 'after:absolute after:-bottom-px after:left-0 after:right-0 after:h-0.5 after:bg-indigo-500 after:z-10 relative';
  }

  return (
    <div
      className={`group flex items-center gap-1.5 rounded-lg py-1.5 pr-2 text-sm transition-all duration-200 ${
        movingNodeId === node.id
          ? 'bg-indigo-100 ring-2 ring-indigo-400 dark:bg-indigo-500/20 dark:ring-indigo-400'
          : isSelected
            ? 'bg-indigo-50 text-indigo-900 shadow-sm dark:bg-indigo-500/10 dark:text-indigo-300'
            : 'text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/50'
      } ${node.archived ? 'opacity-40 grayscale-[0.5]' : ''} ${
        movingNodeId && movingNodeId !== node.id ? 'cursor-pointer detail:cursor-default' : ''
      } ${
        targetParentId === node.id ? 'ring-2 ring-green-500 dark:ring-green-400' : ''
      } ${dropIndicatorClass}`}
      style={{ paddingLeft: `${6 + depth * 18}px` }}
      data-testid={`topic-node-${node.id}`}
      onClick={() => {
        if (movingNodeId && movingNodeId !== node.id) {
          move.setTargetParentId(node.id);
        } else {
          onSelect();
        }
      }}
      onDragOver={move.handleDragOver(node)}
      onDragLeave={move.handleDragLeave}
      onDrop={move.handleDrop(node)}
    >
      {/* Expand / collapse toggle */}
      <button
        type="button"
        aria-label={isExpanded ? d.collapseButton : d.expandButton}
        onClick={(e) => { e.stopPropagation(); onToggleExpand(); }}
        className="w-4 flex-shrink-0 text-center text-xs text-zinc-400 disabled:invisible"
        disabled={node.children.length === 0}
      >
        {node.children.length > 0 ? (isExpanded ? '▾' : '▸') : ''}
      </button>

      {/* Drag handle */}
      <span
        draggable
        onDragStart={move.handleDragStart(node.id)}
        onDragEnd={move.handleDragEnd}
        onClick={(e) => e.stopPropagation()}
        className="flex-shrink-0 cursor-grab text-zinc-300 transition-colors group-hover:text-zinc-500 dark:text-zinc-600 dark:group-hover:text-zinc-400 select-none active:cursor-grabbing"
        data-testid={`drag-handle-${node.id}`}
        aria-label={d.dragToReorder}
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8h16M4 16h16" />
        </svg>
      </span>

      {/* Title — inline edit or text */}
      {inlineTitle !== null ? (
        <input
          ref={(el) => { if (el) el.focus(); }}
          value={inlineTitle}
          onChange={(e) => onInlineTitleChange(e.target.value)}
          onBlur={onInlineSave}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); onInlineSave(); }
            if (e.key === 'Escape') onInlineCancel();
          }}
          onClick={(e) => e.stopPropagation()}
          className="min-w-0 flex-1 rounded border border-indigo-300 px-1 py-0.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
          data-testid={`inline-edit-${node.id}`}
        />
      ) : (
        <button
          type="button"
          onClick={onTitleClick}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onInlineStart();
          }}
          className="min-w-0 flex-1 truncate text-left font-medium text-zinc-900 hover:text-indigo-700 dark:text-zinc-100 dark:hover:text-indigo-300 cursor-text"
          data-testid={`title-btn-${node.id}`}
        >
          {node.title}
        </button>
      )}

      {/* Status badge */}
      <Badge status={STATUS_BADGE_MAP[node.status] || 'draft'} size="sm">
        {node.status}
      </Badge>

      {/* The topic's own page (RFC 0029): lives beside the tree until the tree is removed */}
      <Link
        href={adminTopicHref(node.id)}
        aria-label={d.openTopicPageLabel(node.title)}
        onClick={(e) => e.stopPropagation()}
        draggable={false}
        className="flex-shrink-0 text-xs text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400"
        data-testid={`open-topic-${node.id}`}
      >
        {d.openTopicPage}
      </Link>

      {/* Add child */}
      <button
        type="button"
        aria-label={`${d.addChildButton} to ${node.title}`}
        onClick={(e) => { e.stopPropagation(); onAddChild(); }}
        className="flex-shrink-0 text-xs text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400"
      >
        {d.addChildButton}
      </button>

      {/* Archive */}
      <button
        type="button"
        aria-label={`Archive ${node.title}`}
        onClick={(e) => { e.stopPropagation(); onArchive(); }}
        className="flex-shrink-0 text-xs text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
      >
        {d.archiveButton}
      </button>

      {/* Mobile reordering buttons */}
      {movingNodeId === node.id ? (
        <div className="flex items-center gap-1 detail:hidden flex-wrap">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); move.moveNodeLocally(node.id, 'up'); }}
            className="text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400"
            aria-label="Move up"
            title={d.moveUp}
          >
            ▲
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); move.moveNodeLocally(node.id, 'down'); }}
            className="text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400"
            aria-label="Move down"
            title={d.moveDown}
          >
            ▼
          </button>
          {targetParentId && (
            <span className="text-xs text-green-600 dark:text-green-400">
              → {move.activeNodes.find((n) => n.id === targetParentId)?.title || 'Destino'}
            </span>
          )}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); move.confirmMove(); }}
            className="text-xs text-green-600 hover:text-green-700 dark:text-green-400 dark:hover:text-green-300"
            aria-label="Confirm move"
            title="Save the move"
          >
            ✓
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); move.cancelMove(); }}
            className="text-xs text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
            aria-label="Cancel move"
            title="Cancel move"
          >
            ✕
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            move.startMoving(node.id);
          }}
          className="flex-shrink-0 text-xs text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 detail:hidden"
          aria-label={d.reorderTitle}
          title={d.reorderTitle}
        >
          ⇅
        </button>
      )}
    </div>
  );
}
