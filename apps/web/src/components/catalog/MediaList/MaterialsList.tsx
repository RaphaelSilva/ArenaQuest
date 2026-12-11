'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import type { Media } from '@web/lib/topics-api';
import { mediaDisplayTitle } from '@web/lib/media-display';
import { useDict } from '@web/context/dict-context';

// Code-split stages using next/dynamic with ssr: false
const AudioStage = dynamic(() => import('./AudioStage'), { ssr: false });
const PdfStage = dynamic(() => import('./PdfStage'), { ssr: false });

type MaterialsListProps = {
  /** The topic's ready non-video media, already in the order they must be listed. */
  materials: Media[];
  /** Called when a row is opened or its content is interacted with. */
  onInteraction?: () => void;
};

function isPdf(type: string): boolean {
  return type.toLowerCase().includes('pdf');
}

function isAudio(type: string): boolean {
  const lowerType = type.toLowerCase();
  return lowerType.includes('audio') || lowerType.includes('mp3') || lowerType.includes('wav');
}

function getMediaTypeIcon(type: string): string {
  if (isPdf(type)) return '📄';
  if (isAudio(type)) return '🎵';
  return '📎';
}

function getMediaTypeLabel(type: string): string {
  if (isPdf(type)) return 'PDF';
  if (isAudio(type)) return 'Audio';
  return 'Document';
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}

/**
 * The topic's non-video media (PDF, audio, anything else) as expandable rows
 * under their own heading (RFC 0028 §4). Renders nothing when there are none.
 */
export function MaterialsList({ materials, onInteraction }: MaterialsListProps) {
  const dict = useDict();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (materials.length === 0) return null;

  const toggleExpand = (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
    } else {
      setExpandedId(id);
      onInteraction?.();
    }
  };

  return (
    <section className="mb-8">
      <h2
        className="mb-4 text-[13px] font-semibold uppercase tracking-widest"
        style={{ color: 'var(--aq-text2)' }}
      >
        {dict.catalog.lessonMedia.materialsTitle}
      </h2>
      <ul className="flex flex-col gap-3">
        {materials.map((m) => {
          const isExpanded = expandedId === m.id;
          const pdf = isPdf(m.type);
          const audio = isAudio(m.type);
          const fileSize = formatFileSize(m.sizeBytes);
          const panelId = `material-panel-${m.id}`;

          return (
            <li
              key={m.id}
              className="overflow-hidden rounded-[10px] border transition-all duration-200"
              style={{
                borderColor: 'var(--aq-border)',
                background: 'var(--aq-bg2)',
              }}
            >
              {/* Row header */}
              <button
                type="button"
                onClick={() => toggleExpand(m.id)}
                aria-expanded={isExpanded}
                aria-controls={panelId}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between p-4 text-left transition-colors hover:bg-[var(--aq-bg3)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--aq-accent)]"
              >
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex-shrink-0 text-[20px]" aria-hidden>
                    {getMediaTypeIcon(m.type)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-[14px] font-bold"
                      style={{
                        fontFamily: 'var(--font-space-grotesk), sans-serif',
                        color: 'var(--aq-text)',
                      }}
                    >
                      {mediaDisplayTitle(m)}
                    </span>
                    <span className="mt-0.5 block text-[12px]" style={{ color: 'var(--aq-text2)' }}>
                      {fileSize}
                    </span>
                  </span>
                </span>

                {/* Badge, trailing slot and chevron */}
                <span className="ml-4 flex flex-shrink-0 items-center gap-3">
                  <span
                    className="rounded-[6px] px-2 py-0.5 text-[10px] font-semibold uppercase"
                    style={{ background: 'var(--aq-bg4)', color: 'var(--aq-text2)' }}
                  >
                    {getMediaTypeLabel(m.type)}
                  </span>
                  {/* Trailing slot: the RFC 0023 acknowledgment mark goes here. */}
                  <span data-slot="row-trailing" aria-hidden />
                  <span
                    aria-hidden
                    className="text-[14px] font-medium transition-transform duration-200"
                    style={{
                      color: 'var(--aq-text2)',
                      transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                    }}
                  >
                    ▶
                  </span>
                </span>
              </button>

              {/* Collapsible stage */}
              {isExpanded && (
                <div
                  id={panelId}
                  className="border-t p-4"
                  style={{ borderColor: 'var(--aq-border)', background: 'var(--aq-bg3)' }}
                >
                  {audio && <AudioStage url={m.url} onInteraction={onInteraction} />}
                  {pdf && (
                    <PdfStage
                      url={m.url}
                      originalName={m.originalName}
                      fileSize={fileSize}
                      onInteraction={onInteraction}
                    />
                  )}
                  {!audio && !pdf && (
                    <div className="p-3 text-center text-[13px]" style={{ color: 'var(--aq-text2)' }}>
                      <a
                        href={m.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline hover:text-[var(--aq-accent)]"
                        onClick={onInteraction}
                      >
                        {dict.catalog.mediaCard.open}
                      </a>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
