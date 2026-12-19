'use client';

import { IdCopySection } from '@web/components/admin/shared/IdCopySection';
import { useDict } from '@web/context/dict-context';

/** The topic id, readable and selectable, with a button that copies it and says so. */
export function TopicIdSection({ topicId }: { topicId: string }) {
  const dict = useDict();
  const d = dict.admin.topics.settings;

  return (
    <IdCopySection
      value={topicId}
      headingId="ts-id-heading"
      heading={d.idHeading}
      description={d.idHelp}
      copyLabel={d.copyId}
      copiedLabel={d.idCopied}
      copyFailedLabel={d.idCopyFailed}
      valueTestId="topic-id-value"
    />
  );
}
