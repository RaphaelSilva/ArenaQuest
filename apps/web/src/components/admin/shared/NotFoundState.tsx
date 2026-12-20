import Link from 'next/link';

type NotFoundStateProps = {
  title: string;
  message: string;
  /** The way back — the menu's start screen. */
  backHref: string;
  backLabel: string;
  /** A load failure's message; when set it replaces the not-found copy. */
  error?: string;
  testId?: string;
};

/**
 * What an item's address shows when the id matches nothing — or when the
 * item could not be loaded — with the link back to the start screen.
 */
export function NotFoundState({ title, message, backHref, backLabel, error = '', testId }: NotFoundStateProps) {
  return (
    <div
      className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-8 text-center"
      data-testid={testId}
    >
      {error ? (
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      ) : (
        <>
          <h1
            className="text-xl font-bold"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif" }}
          >
            {title}
          </h1>
          <p className="max-w-md text-sm" style={{ color: 'var(--aq-text2)' }}>{message}</p>
        </>
      )}
      <Link
        href={backHref}
        className="flex min-h-11 items-center text-sm font-semibold hover:underline"
        style={{ color: 'var(--aq-accent)' }}
      >
        {backLabel}
      </Link>
    </div>
  );
}
