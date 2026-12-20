'use client';

import { useState } from 'react';
import { SettingsSection } from '@web/components/admin/shared/SettingsSection';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { Badge, Button } from '@web/components/design-system';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { AdminEventsApiError, type AdminEvent, type AdminEventStatus } from '@web/lib/admin-events-api';

type EventStatusSectionProps = {
  event: AdminEvent;
  /** Whether the session holds the `admin` role the API requires to publish. */
  canPublish: boolean;
  showToast: ShowToast;
};

/**
 * *Status*: today's transitions, each one `PATCH { status }` saved at once —
 * a draft or an archived event is published, a published or an archived event
 * goes back to draft; archiving is the *Arquivar* section's, which asks first.
 *
 * Publishing is `admin`-only. A content creator gets *Publicar* disabled with
 * the reason beside it; the rule is not re-derived here, and a `403` that
 * still arrives shows the API's refusal.
 */
export function EventStatusSection({ event, canPublish, showToast }: EventStatusSectionProps) {
  const client = useApiClient();
  const { replace } = useAdminEvent();
  const dict = useDict();
  const d = dict.admin.events;

  const [pending, setPending] = useState<AdminEventStatus | null>(null);
  const [error, setError] = useState('');

  async function transition(next: AdminEventStatus, doneMessage: string) {
    if (pending) return;
    setPending(next);
    setError('');
    try {
      replace(await client.adminEvents.update(event.id, { status: next }));
      showToast(doneMessage, 'success');
    } catch (err) {
      setError(err instanceof AdminEventsApiError && err.status === 403 ? d.publish.forbidden : d.publish.errorTransition);
    } finally {
      setPending(null);
    }
  }

  const stateNote =
    event.status === 'published' ? d.publish.statePublished : event.status === 'archived' ? d.publish.stateArchived : d.publish.stateDraft;

  return (
    <SettingsSection headingId="evs-status-heading" heading={d.publish.sectionTitle} description={d.settings.statusHelp}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex-shrink-0" data-testid="event-settings-status">
          <Badge status={event.status}>{d.status[event.status]}</Badge>
        </span>
        <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{stateNote}</p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {event.status !== 'published' && (
          <Button
            type="button"
            variant="primary"
            size="md"
            className="min-h-11"
            disabled={!canPublish || pending !== null}
            isLoading={pending === 'published'}
            onClick={() => transition('published', d.settings.published)}
          >
            {d.publish.publishButton}
          </Button>
        )}
        {event.status !== 'draft' && (
          <Button
            type="button"
            variant="secondary"
            size="md"
            className="min-h-11"
            disabled={pending !== null}
            isLoading={pending === 'draft'}
            onClick={() => transition('draft', d.settings.movedToDraft)}
          >
            {d.publish.unpublishButton}
          </Button>
        )}
      </div>

      {!canPublish && event.status !== 'published' && (
        <p className="mt-2 text-xs" style={{ color: 'var(--aq-text2)' }}>{d.publish.adminOnly}</p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      )}
    </SettingsSection>
  );
}
