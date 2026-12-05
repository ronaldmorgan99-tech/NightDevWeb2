/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, useEffect, useLayoutEffect, lazy, Suspense } from 'react';
import { AuthProvider } from './context/AuthContext';
import { MessagingProvider } from './context/MessagingContext';
import MainLayout from './layouts/MainLayout';
import AdminLayout from './layouts/AdminLayout';
import { ApiError } from './lib/api';
import { getStudioRouteMode } from './lib/studioRouting';

// Load and apply theme colors from settings
const loadThemeSettings = async () => {
  try {
    const response = await fetch('/api/settings');
    if (!response.ok) return;
    
    const data = await response.json();
    const settingsMap: Record<string, any> = Array.isArray(data)
      ? data.reduce((acc: Record<string, any>, item: any) => {
        acc[item.key] = item.value;
        return acc;
      }, {})
      : data;
    
    // Apply primary accent color if it exists
    if (settingsMap.primary_accent_color) {
      document.documentElement.style.setProperty('--color-neon-cyan', settingsMap.primary_accent_color);
    }
    
  } catch (err) {
    console.error('Failed to load theme settings:', err);
  }
};

// Shimmering skeleton loading fallback
const LoadingFallback = () => (
  <div className="min-h-screen p-6 space-y-6">
    <div className="cyber-card p-6 overflow-hidden relative">
      <div className="h-8 w-1/3 bg-white/5 rounded-lg shimmer-block" />
      <div className="mt-4 h-4 w-2/3 bg-white/5 rounded shimmer-block" style={{ animationDelay: '0.15s' }} />
      <div className="mt-3 h-4 w-1/2 bg-white/5 rounded shimmer-block" style={{ animationDelay: '0.3s' }} />
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="cyber-card p-6 h-40 shimmer-block" style={{ animationDelay: '0.1s' }} />
      <div className="cyber-card p-6 h-40 shimmer-block" style={{ animationDelay: '0.2s' }} />
    </div>
    <div className="cyber-card p-6 h-32 shimmer-block" style={{ animationDelay: '0.35s' }} />
  </div>
);

const HomePage = lazy(() => import('./pages/HomePage'));
const ForumsPage = lazy(() => import('./pages/ForumsPage'));
const ForumViewPage = lazy(() => import('./pages/ForumViewPage'));
const ThreadViewPage = lazy(() => import('./pages/ThreadViewPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage'));
const AdminModerationPage = lazy(() => import('./pages/admin/AdminModerationPage'));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage'));
const AdminSectorsPage = lazy(() => import('./pages/admin/AdminSectorsPage'));
const AdminTagsPage = lazy(() => import('./pages/admin/AdminTagsPage'));
const AdminStorePage = lazy(() => import('./pages/admin/AdminStorePage'));
const AdminAnalyticsPage = lazy(() => import('./pages/admin/AdminAnalyticsPage'));
const AdminIntegrationsPage = lazy(() => import('./pages/admin/AdminIntegrationsPage'));
const AdminSupportPage = lazy(() => import('./pages/admin/AdminSupportPage'));
const AdminContentPage = lazy(() => import('./pages/admin/AdminContentPage'));
const AdminSubmissionsPage = lazy(() => import('./pages/admin/AdminSubmissionsPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const StorePage = lazy(() => import('./pages/StorePage'));
const MembersPage = lazy(() => import('./pages/MembersPage'));
const SupportPage = lazy(() => import('./pages/SupportPage'));
const HelpPage = lazy(() => import('./pages/HelpPage'));
const InfoPage = lazy(() => import('./pages/InfoPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const CreateThreadPage = lazy(() => import('./pages/CreateThreadPage'));
const MessagesPage = lazy(() => import('./pages/MessagesPage'));
const DiscordPage = lazy(() => import('./pages/DiscordPage'));
const CommunityPage = lazy(() => import('./pages/CommunityPage'));
const LfgPage = lazy(() => import('./pages/LfgPage'));
const FeedbackPage = lazy(() => import('./pages/FeedbackPage'));
const BugReportPage = lazy(() => import('./pages/BugReportPage'));
const ServersPage = lazy(() => import('./pages/ServersPage'));
const NewsPage = lazy(() => import('./pages/NewsPage'));
const StudioUnavailablePage = lazy(() => import('./pages/ComingSoonPage'));
const VeoStudioPage = lazy(() => import('./pages/VeoStudioPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status === 404) {
          return false;
        }
        return failureCount < 1;
      },
      refetchOnWindowFocus: false,
      staleTime: 30_000
    }
  }
});
const studioRouteMode = getStudioRouteMode(import.meta.env.VITE_ENABLE_STUDIO);

const CustomCursor = () => {
  const [enabled, setEnabled] = useState(false);

  // Determine availability (runs once)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const prefersReduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isTouch = 'ontouchstart' in window || (navigator && (navigator as any).maxTouchPoints > 0);

    setEnabled(!prefersReduce && !isTouch);
  }, []);

  // Attach pointer listeners when enabled; keep hook order stable by declaring unconditionally
  useEffect(() => {
    if (!enabled) return;

    const cursor = document.querySelector('.custom-cursor') as HTMLElement;
    if (!cursor) return;

    let rafId = 0;
    const handlePointerMove = (e: PointerEvent) => {
      rafId = requestAnimationFrame(() => {
        cursor.style.left = `${e.clientX}px`;
        cursor.style.top = `${e.clientY}px`;

        const target = e.target as HTMLElement;
        const isClickable = !!target?.closest('a, button, [role="button"], input[type="button"], input[type="submit"], input[type="checkbox"], input[type="radio"], select, label, .cursor-pointer');

        if (isClickable) {
          cursor.classList.add('scale-150');
        } else {
          cursor.classList.remove('scale-150');
        }
      });
    };

    const handlePointerDown = () => cursor.classList.add('scale-75');
    const handlePointerUp = () => cursor.classList.remove('scale-75');

    window.addEventListener('pointermove', handlePointerMove, { passive: true, capture: true });
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove, { capture: true });
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      className="custom-cursor cursor-glow"
      style={{
        transform: 'translate(-2px, -2px)',
        left: '-100px',
        top: '-100px'
      }}
    />
  );
};

const ScrollToTop = () => {
  const { pathname, search } = useLocation();

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname, search]);

  return null;
};

export default function App() {
  useLayoutEffect(() => {
    loadThemeSettings();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MessagingProvider>
          <CustomCursor />
          <HashRouter>
            <ScrollToTop />
            <Routes>
              <Route path="/" element={<MainLayout />}>
                <Route index element={<Suspense fallback={<LoadingFallback />}><HomePage /></Suspense>} />
                <Route path="forums" element={<Suspense fallback={<LoadingFallback />}><ForumsPage /></Suspense>} />
                <Route path="forums/:id" element={<Suspense fallback={<LoadingFallback />}><ForumViewPage /></Suspense>} />
                <Route path="forums/:id/new" element={<Suspense fallback={<LoadingFallback />}><CreateThreadPage /></Suspense>} />
                <Route path="threads/:id" element={<Suspense fallback={<LoadingFallback />}><ThreadViewPage /></Suspense>} />
                <Route path="members" element={<Suspense fallback={<LoadingFallback />}><MembersPage /></Suspense>} />
                <Route path="profile" element={<Suspense fallback={<LoadingFallback />}><ProfilePage /></Suspense>} />
                <Route path="profile/:id" element={<Suspense fallback={<LoadingFallback />}><ProfilePage /></Suspense>} />
                <Route path="store" element={<Suspense fallback={<LoadingFallback />}><StorePage /></Suspense>} />
                <Route path="support" element={<Suspense fallback={<LoadingFallback />}><SupportPage /></Suspense>} />
                <Route path="contact" element={<Suspense fallback={<LoadingFallback />}><SupportPage /></Suspense>} />
                <Route path="help" element={<Suspense fallback={<LoadingFallback />}><HelpPage /></Suspense>} />
                <Route path="rules" element={<Suspense fallback={<LoadingFallback />}><InfoPage /></Suspense>} />
                <Route path="privacy" element={<Suspense fallback={<LoadingFallback />}><InfoPage /></Suspense>} />
                <Route path="terms" element={<Suspense fallback={<LoadingFallback />}><InfoPage /></Suspense>} />
                <Route path="settings" element={<Suspense fallback={<LoadingFallback />}><SettingsPage /></Suspense>} />
                <Route path="messages" element={<Suspense fallback={<LoadingFallback />}><MessagesPage /></Suspense>} />
                <Route path="discord" element={<Suspense fallback={<LoadingFallback />}><DiscordPage /></Suspense>} />
                {/* Deep-link destinations for the Discord bot (welcome DM, /site, /lfg, feedback, bugs, tickets). */}
                <Route path="lfg" element={<Suspense fallback={<LoadingFallback />}><LfgPage /></Suspense>} />
                <Route path="feedback" element={<Suspense fallback={<LoadingFallback />}><FeedbackPage /></Suspense>} />
                <Route path="bugs" element={<Suspense fallback={<LoadingFallback />}><BugReportPage /></Suspense>} />
                <Route path="commands" element={<Suspense fallback={<LoadingFallback />}><CommunityPage /></Suspense>} />
                <Route path="tickets" element={<Navigate to="/support" replace />} />
                {/* /site is the bot's "link to the website" target; it lands on the home page. */}
                <Route path="site" element={<Navigate to="/" replace />} />
                <Route path="servers" element={<Suspense fallback={<LoadingFallback />}><ServersPage /></Suspense>} />
                <Route path="news" element={<Suspense fallback={<LoadingFallback />}><NewsPage /></Suspense>} />
                <Route path="login" element={<Suspense fallback={<LoadingFallback />}><LoginPage /></Suspense>} />
                <Route path="register" element={<Suspense fallback={<LoadingFallback />}><RegisterPage /></Suspense>} />
                <Route
                  path="studio"
                  element={
                    <Suspense fallback={<LoadingFallback />}>
                      {studioRouteMode === 'studio-enabled' ? <VeoStudioPage /> : <StudioUnavailablePage />}
                    </Suspense>
                  }
                />
                <Route path="*" element={<Suspense fallback={<LoadingFallback />}><NotFoundPage /></Suspense>} />
              </Route>
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<Suspense fallback={<LoadingFallback />}><AdminDashboard /></Suspense>} />
                <Route path="users" element={<Suspense fallback={<LoadingFallback />}><AdminUsersPage /></Suspense>} />
                <Route path="moderation" element={<Suspense fallback={<LoadingFallback />}><AdminModerationPage /></Suspense>} />
                <Route path="forums" element={<Suspense fallback={<LoadingFallback />}><AdminSectorsPage /></Suspense>} />
                <Route path="tags" element={<Suspense fallback={<LoadingFallback />}><AdminTagsPage /></Suspense>} />
                <Route path="store" element={<Suspense fallback={<LoadingFallback />}><AdminStorePage /></Suspense>} />
                <Route path="integrations" element={<Suspense fallback={<LoadingFallback />}><AdminIntegrationsPage /></Suspense>} />
                <Route path="analytics" element={<Suspense fallback={<LoadingFallback />}><AdminAnalyticsPage /></Suspense>} />
                <Route path="support" element={<Suspense fallback={<LoadingFallback />}><AdminSupportPage /></Suspense>} />
                <Route path="settings" element={<Suspense fallback={<LoadingFallback />}><AdminSettingsPage /></Suspense>} />
                <Route path="content" element={<Suspense fallback={<LoadingFallback />}><AdminContentPage /></Suspense>} />
                <Route path="submissions" element={<Suspense fallback={<LoadingFallback />}><AdminSubmissionsPage /></Suspense>} />
              </Route>
            </Routes>
          </HashRouter>
        </MessagingProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
