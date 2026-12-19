import type { ReactNode } from 'react';

type SettingsSectionProps = {
  /** The heading's id — a section's control names itself with `aria-labelledby`. */
  headingId: string;
  heading: string;
  /** One line under the heading; give it `descriptionId` to describe a control. */
  description?: ReactNode;
  descriptionId?: string;
  children: ReactNode;
};

/**
 * One group of the *Ajustes* tab: a heading, an optional line of help and the
 * group's controls. The tab is a list of these, so a later setting is one more
 * section and never a restructure (RFC 0029, R3).
 */
export function SettingsSection({ headingId, heading, description, descriptionId, children }: SettingsSectionProps) {
  return (
    <section
      aria-labelledby={headingId}
      className="border-b py-5 first:pt-0"
      style={{ borderColor: 'var(--aq-border)' }}
    >
      <h2 id={headingId} className="text-sm font-semibold" style={{ color: 'var(--aq-text)' }}>
        {heading}
      </h2>
      {description && (
        <p id={descriptionId} className="mt-1 text-xs" style={{ color: 'var(--aq-text3)' }}>
          {description}
        </p>
      )}
      <div className="mt-3">{children}</div>
    </section>
  );
}
