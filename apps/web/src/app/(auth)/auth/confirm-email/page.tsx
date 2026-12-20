'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { confirmEmailChange, ProfileApiError } from '@web/lib/profile-api';
import { useAuth } from '@web/hooks/use-auth';
import { Spinner } from '@web/components/spinner';
import { Logo } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';

type ErrorReason = 'invalid' | 'taken' | 'rateLimited' | 'network';

type ConfirmState =
  | { kind: 'pending' }
  | { kind: 'success' }
  | { kind: 'error'; reason: ErrorReason };

const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';
const PRIMARY = { width: '100%', minHeight: 44, padding: 13, borderRadius: 10, border: 'none', fontFamily: FONT_TITLE, fontSize: 15, fontWeight: 700, cursor: 'pointer', background: 'var(--aq-accent)', color: '#0B0E17', boxShadow: '0 4px 20px oklch(0.74 0.19 52 / 0.35)' } as const;
const SECONDARY = { width: '100%', minHeight: 44, padding: 13, borderRadius: 10, border: '1px solid var(--aq-border2)', background: 'var(--aq-bg3)', fontFamily: 'var(--font-dm-sans), DM Sans, sans-serif', fontSize: 14, fontWeight: 500, cursor: 'pointer', color: 'var(--aq-text2)' } as const;

function reasonOf(err: unknown): ErrorReason {
  if (!(err instanceof ProfileApiError)) return 'invalid';
  if (err.code === 'NetworkError') return 'network';
  if (err.code === 'EmailTaken') return 'taken';
  if (err.code === 'TooManyRequests') return 'rateLimited';
  return 'invalid';
}

/**
 * The page the e-mail change link opens (RFC 0031 §8). Anonymous, like
 * activation and password reset: it works with no session, confirms once on
 * load, and never shows the token. A confirmed change revokes every session of
 * the user, so this tab's session — if it has one — is ended too, and the way
 * on is the sign-in page, with the new address.
 */
function ConfirmEmailInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams?.get('token') ?? '';
  const { isLoading, logout } = useAuth();
  const [state, setState] = useState<ConfirmState>(token ? { kind: 'pending' } : { kind: 'error', reason: 'invalid' });
  const dict = useDict();
  const d = dict.auth.confirmEmail;
  // A token is spent by its first use: a second call (React's development
  // double effect) would answer `InvalidToken` over the success.
  const sentRef = useRef(false);

  const runConfirm = useCallback(async () => {
    try {
      await confirmEmailChange(token);
    } catch (err) {
      setState({ kind: 'error', reason: reasonOf(err) });
      return;
    }
    // The API already revoked every refresh token; this clears the cookie and
    // the in-memory session here, and tells the other tabs.
    await logout().catch(() => {});
    setState({ kind: 'success' });
  }, [token, logout]);

  useEffect(() => {
    // Wait for the session restore to settle, so it cannot land after the
    // sign-out below with a token minted just before the revocation.
    if (!token || isLoading || sentRef.current) return;
    sentRef.current = true;
    // The setState calls inside `runConfirm` run after its awaits, not within the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void runConfirm();
  }, [token, isLoading, runConfirm]);

  const retry = useCallback(() => {
    setState({ kind: 'pending' });
    void runConfirm();
  }, [runConfirm]);

  const errorCopy = state.kind === 'error'
    ? {
        invalid: { title: d.errorInvalidTitle, message: d.errorInvalidMessage },
        taken: { title: d.errorTakenTitle, message: d.errorTakenMessage },
        rateLimited: { title: d.errorRateLimitedTitle, message: d.errorRateLimitedMessage },
        network: { title: d.errorNetworkTitle, message: d.errorNetworkMessage },
      }[state.reason]
    : null;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--aq-bg)', color: 'var(--aq-text)', fontFamily: 'var(--font-dm-sans), DM Sans, sans-serif', padding: 24 }}>
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)', backgroundSize: '48px 48px', maskImage: 'radial-gradient(ellipse 80% 80% at 50% 50%, black 30%, transparent 100%)' }} />
        <div style={{ position: 'absolute', width: 600, height: 600, borderRadius: '50%', background: 'radial-gradient(circle, oklch(0.74 0.19 52 / 0.10) 0%, transparent 70%)', top: -200, right: -100 }} />
      </div>

      <div style={{ position: 'relative', zIndex: 1, width: '100%', maxWidth: 440, padding: 'clamp(28px, 8vw, 40px) clamp(20px, 7vw, 36px)', background: 'var(--aq-bg2)', border: '1px solid var(--aq-border)', borderRadius: 16, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }} className="aq-anim">
        <Logo className="mb-2" />

        {state.kind === 'pending' && (
          <div role="status" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
            <Spinner className="h-8 w-8" />
            <h1 style={{ fontFamily: FONT_TITLE, fontSize: 20, fontWeight: 700 }}>{d.pendingTitle}</h1>
            <p style={{ fontSize: 13, color: 'var(--aq-text2)', lineHeight: 1.6 }}>{d.pendingMessage}</p>
          </div>
        )}

        {state.kind === 'success' && (
          <>
            <div className="aq-success-icon" aria-hidden="true" style={{ width: 64, height: 64, borderRadius: '50%', background: 'oklch(0.68 0.17 150 / 0.15)', border: '2px solid var(--aq-accent3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28 }}>
              ✓
            </div>
            <h1 style={{ fontFamily: FONT_TITLE, fontSize: 22, fontWeight: 700 }}>{d.successTitle}</h1>
            <p style={{ fontSize: 13, color: 'var(--aq-text2)', lineHeight: 1.6, maxWidth: 320 }}>{d.successMessage}</p>
            <button type="button" onClick={() => router.replace('/login')} style={{ ...PRIMARY, marginTop: 8 }}>
              {d.successButton}
            </button>
          </>
        )}

        {state.kind === 'error' && errorCopy && (
          <>
            <div aria-hidden="true" style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--aq-error-bg)', border: '2px solid var(--aq-error)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, color: 'var(--aq-error)' }}>
              !
            </div>
            <h1 style={{ fontFamily: FONT_TITLE, fontSize: 22, fontWeight: 700 }}>{errorCopy.title}</h1>
            <p role="alert" style={{ fontSize: 13, color: 'var(--aq-text2)', lineHeight: 1.6, maxWidth: 340 }}>{errorCopy.message}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', marginTop: 8 }}>
              {state.reason === 'network' && (
                <button type="button" onClick={retry} style={PRIMARY}>{d.retryButton}</button>
              )}
              <button type="button" onClick={() => router.push('/login')} style={SECONDARY}>{d.backToLogin}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function ConfirmEmailPage() {
  // useSearchParams() must sit inside <Suspense> for the build-time prerender.
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--aq-bg)' }}><Spinner className="h-8 w-8" /></div>}>
      <ConfirmEmailInner />
    </Suspense>
  );
}
