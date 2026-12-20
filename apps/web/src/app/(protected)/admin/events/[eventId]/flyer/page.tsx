'use client';

export const runtime = 'edge';

import { FlyerSection } from '@web/components/admin/events/FlyerSection';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useDict } from '@web/context/dict-context';

/**
 * `/admin/events/{id}` Flyer tab. No save bar: an upload or a removal is
 * written at once, and the page says so.
 */
export default function AdminEventFlyerPage() {
  const { event, replace, refresh } = useAdminEvent();
  const dict = useDict();
  if (!event) return null;

  return (
    <div className="space-y-4 pb-6" data-testid="event-flyer-tab">
      <p className="text-sm" style={{ color: 'var(--text2)' }}>{dict.admin.events.flyerTab.saveNote}</p>
      <FlyerSection
        eventId={event.id}
        flyer={event.flyer}
        onFlyerChanged={() => void refresh()}
        onEventReplaced={replace}
      />
    </div>
  );
}
