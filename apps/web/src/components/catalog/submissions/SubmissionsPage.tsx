'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useTopicPageState } from '@web/context/topic-page-context';
import { useHasRole } from '@web/hooks/use-auth';
import {
  SubmissionsApiError,
  type SubmissionSummary,
  type SubmissionView,
  type uploadToPresignedUrl,
} from '@web/lib/submissions-api';
import { AllTab } from './AllTab';
import { ClassTab } from './ClassTab';
import { MineTab } from './MineTab';
import { QuotaLine } from './QuotaLine';
import { SubmissionViewer } from './SubmissionViewer';

export type SubmissionsTab = 'mine' | 'class' | 'all';

/** The direct-link viewer holds one item, so there is nowhere to step to. */
const stayOnLinked = () => undefined;

/**
 * Tabs the caller gets: staff *All* (the default, so moderation stays in front)
 * and *Mine*; students *Mine*, plus *Class* while sharing is on. Staff get no
 * *Class* tab — *All* already holds everything shared.
 */
export function tabsFor(isStaff: boolean, sharingEnabled: boolean): SubmissionsTab[] {
  if (isStaff) return ['all', 'mine'];
  return sharingEnabled ? ['mine', 'class'] : ['mine'];
}

/** The tab's placeholder while its code or its first requests are loading. */
export function SubmissionsTabSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-hidden="true">
      <div className="h-4 w-56 rounded bg-[var(--aq-bg3)]" />
      <div className="h-11 w-48 rounded-[10px] bg-[var(--aq-bg3)]" />
      <div
        className="h-[100px] rounded-[12px] border border-[var(--aq-border)]"
        style={{ background: 'var(--aq-bg2)' }}
      />
    </div>
  );
}

type SubmissionsPageProps = {
  /**
   * The direct link (`/catalog/[id]/submissions/[sid]`): opens the viewer on
   * this submission. A submission the caller cannot see renders the same
   * not-found state as an unreadable topic, so the link reveals nothing.
   */
  submissionId?: string;
  /** The PUT; injectable for tests. */
  upload?: typeof uploadToPresignedUrl;
};

/**
 * The *Demonstrations* tab of the topic page: the quota line, the segmented
 * control driven by `?tab=` and the active list. The breadcrumb and the title
 * are the topic shell's, and so is the topic — read from the shell's context,
 * never fetched again. Staff land on *All* and upload from *Mine*, where their
 * quota line shows.
 */
export function SubmissionsPage({ submissionId, upload }: SubmissionsPageProps) {
  const dict = useDict();
  const t = dict.submissions;
  const client = useApiClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isStaff = useHasRole(ROLES.ADMIN, ROLES.CONTENT_CREATOR);
  // The shell owns the topic's loading and not-found states; until it is ready
  // this tab requests nothing and renders nothing of its own.
  const shell = useTopicPageState();
  const topicId = shell.status === 'ready' ? shell.data.topicId : null;

  const [summary, setSummary] = useState<SubmissionSummary | null>(null);
  const [linked, setLinked] = useState<SubmissionView | null>(null);
  const [linkedOpen, setLinkedOpen] = useState(true);
  const [state, setState] = useState<'loading' | 'ready' | 'notFound' | 'error'>('loading');

  useEffect(() => {
    if (!topicId) return;
    let active = true;
    Promise.allSettled([
      client.submissions.summary(topicId),
      submissionId ? client.submissions.getOne(topicId, submissionId) : Promise.resolve(null),
    ]).then(([s, one]) => {
      if (!active) return;
      if (s.status === 'fulfilled' && one.status === 'fulfilled') {
        setSummary(s.value);
        setLinked(one.value);
        setState('ready');
        return;
      }
      // The summary shares the catalog gate: its 404 means the topic is not readable.
      // The single read answers 404 for anything the caller may not see.
      const isNotFound = (r: PromiseSettledResult<unknown>) =>
        r.status === 'rejected' && r.reason instanceof SubmissionsApiError && r.reason.code === 'NotFound';
      setState(isNotFound(s) || isNotFound(one) ? 'notFound' : 'error');
    });
    return () => {
      active = false;
    };
  }, [client, topicId, submissionId]);

  const refreshSummary = useCallback(() => {
    if (!topicId) return;
    client.submissions.summary(topicId).then(setSummary, () => {
      // Keep the last known summary; the API re-checks every limit anyway.
    });
  }, [client, topicId]);

  const tabs = summary ? tabsFor(isStaff, summary.sharingEnabled) : [];
  const requested = searchParams.get('tab') as SubmissionsTab | null;
  // A direct link to a classmate's submission lands on *Class* behind the viewer.
  const linkedTab: SubmissionsTab | null = linked && !linked.isMine && tabs.includes('class') ? 'class' : null;
  const active: SubmissionsTab =
    requested && tabs.includes(requested) ? requested : (linkedTab ?? tabs[0] ?? 'mine');

  // Always the page's own path, so switching tabs from a direct link leaves the `[sid]` route.
  const selectTab = (tab: SubmissionsTab) => {
    if (!topicId) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.replace(`/catalog/${encodeURIComponent(topicId)}/submissions?${params.toString()}`, { scroll: false });
  };

  if (!topicId) return null;

  if (state === 'loading') {
    return (
      <div>
        <p className="sr-only" role="status">
          {t.page.loading}
        </p>
        <SubmissionsTabSkeleton />
      </div>
    );
  }

  if (state !== 'ready' || !summary) {
    return (
      <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>
          {state === 'notFound' ? t.page.notFound : t.page.loadError}
        </p>
      </div>
    );
  }

  const labels: Record<SubmissionsTab, string> = { mine: t.tabs.mine, class: t.tabs.class, all: t.tabs.all };

  return (
    <div>
      {(!isStaff || active === 'mine') && (
        <div className="mb-4">
          <QuotaLine summary={summary} />
        </div>
      )}

      {/* A segmented control, not a tablist: the topic's tab bar is the only tab bar on the page. */}
      <div
        role="group"
        aria-label={t.tabs.label}
        className="mb-5 inline-flex max-w-full gap-1 rounded-[10px] border p-1"
        style={{ borderColor: 'var(--aq-border)', background: 'var(--aq-bg2)' }}
      >
        {tabs.map((tab) => {
          const pressed = tab === active;
          return (
            <button
              key={tab}
              type="button"
              aria-pressed={pressed}
              onClick={() => selectTab(tab)}
              className="min-h-11 cursor-pointer rounded-[8px] px-4 text-[13px] font-semibold transition-colors duration-150 hover:text-[var(--aq-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aq-accent)]"
              style={{
                background: pressed ? 'var(--aq-bg4)' : 'transparent',
                color: pressed ? 'var(--aq-accent)' : 'var(--aq-text2)',
              }}
            >
              {labels[tab]}
            </button>
          );
        })}
      </div>

      <div>
        {active === 'mine' ? (
          <MineTab topicId={topicId} summary={summary} onUsageChanged={refreshSummary} upload={upload} />
        ) : active === 'class' ? (
          <ClassTab topicId={topicId} onGoToMine={() => selectTab('mine')} />
        ) : (
          <AllTab topicId={topicId} />
        )}
      </div>

      {linked && linkedOpen && (
        <SubmissionViewer
          items={[linked]}
          currentId={linked.id}
          onNavigate={stayOnLinked}
          onClose={() => setLinkedOpen(false)}
        />
      )}
    </div>
  );
}
