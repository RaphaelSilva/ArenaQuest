'use client';

import { useEffect, useRef, useState } from 'react';
import type { Media } from '@web/lib/admin-media-api';
import { mediaFileNameTitle } from '@web/lib/media-display';
import { useDict } from '@web/context/dict-context';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';
import { MEDIA_TITLE_MAX_LENGTH, type MediaListRowProps } from './MediaListRow';
import { MediaTypeIcon } from './MediaTypeIcon';

type RenameFieldProps = {
  item: Media;
  onSave: (title: string | null) => Promise<boolean>;
  /** Called once the field is done with, saved or not. */
  onDone: () => void;
};

/**
 * The title field *Renomear* puts in place of the title. Like the inline
 * field of the desktop row it saves on blur or Enter when the trimmed value
 * differs from the stored one — an empty value clears the title — and Escape
 * leaves the stored value alone.
 */
function RenameField({ item, onSave, onDone }: RenameFieldProps) {
  const dict = useDict();
  const d = dict.admin.topics.media.list;
  const [draft, setDraft] = useState(item.title ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelOnBlur = useRef(false);
  const committing = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const commit = async () => {
    if (committing.current) return;
    committing.current = true;
    const trimmed = draft.trim();
    const next = trimmed === '' ? null : trimmed;
    if (!cancelOnBlur.current && next !== (item.title ?? null)) await onSave(next);
    onDone();
  };

  return (
    <input
      ref={inputRef}
      type="text"
      value={draft}
      maxLength={MEDIA_TITLE_MAX_LENGTH}
      placeholder={mediaFileNameTitle(item.originalName)}
      aria-label={d.titleLabel(item.originalName)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          cancelOnBlur.current = true;
          e.currentTarget.blur();
        }
      }}
      className="h-11 w-full min-w-0 rounded-lg border bg-transparent px-3 text-sm font-medium focus:border-[var(--aq-accent)] focus:outline-none"
      style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text)' }}
    />
  );
}

const MOVE_BUTTON_CLASS =
  'flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg border transition-colors duration-150 hover:border-[var(--aq-accent)] hover:text-[var(--aq-accent)] disabled:opacity-30 disabled:hover:border-[var(--aq-border2)] disabled:hover:text-[var(--aq-text2)]';

type MediaListPhoneRowProps = MediaListRowProps & {
  /** *Reordenar* is on: the row shows move up and move down instead of its actions button. */
  reorderMode: boolean;
};

/**
 * The media row under 640 px: the title (the file-name title as fallback), the
 * file line, and one button that opens the actions sheet. While *Reordenar* is
 * on, a ready row trades that button for move up and move down, so each action
 * is on the row once. Every control is 44 px.
 */
export function MediaListPhoneRow({
  item,
  readyIndex,
  readyCount,
  deleting,
  onSaveTitle,
  onMove,
  onMoveToTopic,
  onDelete,
  reorderMode,
}: MediaListPhoneRowProps) {
  const dict = useDict();
  const d = dict.admin.topics.media.list;
  const [renaming, setRenaming] = useState(false);
  const isReady = item.status === 'ready';
  const displayName = isReady ? (item.title ?? mediaFileNameTitle(item.originalName)) : item.originalName;
  const isFirst = readyIndex === 0;
  const isLast = readyIndex === readyCount - 1;
  const url = item.url;

  const openFile: ActionMenuItem = {
    key: 'open',
    label: d.openFile,
    disabled: !url,
    onSelect: () => window.open(url, '_blank', 'noopener,noreferrer'),
  };
  const remove: ActionMenuItem = { key: 'delete', label: d.delete, danger: true, disabled: deleting, onSelect: onDelete };
  const actions: ActionMenuItem[] = isReady
    ? [
        { key: 'rename', label: d.rename, onSelect: () => setRenaming(true) },
        { key: 'up', label: d.sheetMoveUp, disabled: isFirst, onSelect: () => onMove('up') },
        { key: 'down', label: d.sheetMoveDown, disabled: isLast, onSelect: () => onMove('down') },
        { key: 'move', label: d.moveToTopic, onSelect: onMoveToTopic },
        openFile,
        remove,
      ]
    : [openFile, remove];

  return (
    <li data-testid="media-phone-row" className="flex min-w-0 items-center gap-3 px-3 py-2">
      <MediaTypeIcon type={item.type} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {renaming ? (
          <RenameField item={item} onSave={onSaveTitle} onDone={() => setRenaming(false)} />
        ) : (
          <span data-testid="media-phone-title" className="truncate text-sm font-medium" style={{ color: 'var(--aq-text)' }}>
            {displayName}
          </span>
        )}
        <span className="truncate text-xs" style={{ color: 'var(--aq-text2)' }}>
          {isReady && (
            <>
              <span>{item.originalName}</span>
              {' • '}
            </>
          )}
          {(item.sizeBytes / 1024 / 1024).toFixed(2)} MB • {item.status}
        </span>
      </div>
      {reorderMode && isReady ? (
        <div className="flex flex-shrink-0 items-center gap-1">
          <button
            type="button"
            data-move-id={item.id}
            data-move-direction="up"
            onClick={() => onMove('up')}
            disabled={isFirst}
            aria-label={d.moveUp(displayName)}
            className={MOVE_BUTTON_CLASS}
            style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
            </svg>
          </button>
          <button
            type="button"
            data-move-id={item.id}
            data-move-direction="down"
            onClick={() => onMove('down')}
            disabled={isLast}
            aria-label={d.moveDown(displayName)}
            className={MOVE_BUTTON_CLASS}
            style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </div>
      ) : (
        <ActionMenu label={d.actionsLabel(displayName)} items={actions} />
      )}
    </li>
  );
}
