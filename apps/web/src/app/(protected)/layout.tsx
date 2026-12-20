'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@web/hooks/use-auth';
import { Spinner } from '@web/components/spinner';
import { Nav } from '@web/components/layout/nav';
import { SidebarProvider } from '@web/context/sidebar-context';
import { ProfileProvider } from '@web/context/profile-context';
import { StandingBanner } from '@web/components/billing/standing-banner';
import { rememberDestination } from '@web/lib/post-login-destination';

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && user === null) {
      // Remember where the visitor was heading (a checkout return, a deep link)
      // so the login page can send them there instead of the dashboard.
      rememberDestination(window.location.pathname + window.location.search);
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  }

  if (user === null) return null;

  return (
    // Mounted only once a session exists, so the one profile read it makes
    // already carries the access token.
    <ProfileProvider>
      <SidebarProvider>
        <div className="flex h-dvh flex-col overflow-hidden">
          <Nav />
          {/* An informational notice only: it wraps nothing, guards nothing and
              withholds nothing below it. `{children}` renders unchanged either
              way — see `standing-banner.tsx`. */}
          <StandingBanner />
          <div className="flex flex-1 flex-col overflow-hidden">{children}</div>
        </div>
      </SidebarProvider>
    </ProfileProvider>
  );
}
