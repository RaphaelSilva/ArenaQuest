import { Button } from '@web/components/design-system';

type SaveBarProps = {
  /** Whether the form differs from what was last saved. */
  dirty: boolean;
  saving: boolean;
  /** What the bar says while `dirty` — *Alterações não salvas*. */
  unsavedLabel: string;
  saveLabel: string;
};

/**
 * The save bar of a tab that holds typed state: the unsaved indicator and the
 * form's submit button. It is sticky inside the shell's scroll area, so the
 * save control stays in view; it must be rendered inside the `<form>` it submits.
 */
export function SaveBar({ dirty, saving, unsavedLabel, saveLabel }: SaveBarProps) {
  return (
    <div
      className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t px-4 py-3 sm:-mx-6 sm:px-6"
      style={{ borderColor: 'var(--aq-border)', background: 'var(--aq-bg)' }}
    >
      <span
        role="status"
        className="min-w-0 truncate text-sm font-medium"
        style={{ color: 'var(--aq-accent)' }}
      >
        {dirty ? unsavedLabel : ''}
      </span>
      <Button type="submit" variant="primary" size="md" className="min-h-11" disabled={saving || !dirty} isLoading={saving}>
        {saveLabel}
      </Button>
    </div>
  );
}
