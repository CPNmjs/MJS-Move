import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AppShell } from '@/layout/AppShell';
import { SplashScreen } from '@/ui';
import { AuthLayout, FocusLayout } from '@/layout/AuthLayout';
import { GuestOnly, RequireActive, RequireAdmin, RequireAuth, RequireOnboarding } from './guards';
import NotFoundPage from './NotFoundPage';
import { RouteError } from './RouteError';

/*
 * Chaque page métier est un `export default` sans props dans src/features/<domaine>/<Page>.tsx,
 * chargée en lazy (code splitting). Les paramètres d'URL se lisent avec `useParams()`.
 */
const page = (loader: () => Promise<{ default: ComponentType }>): LazyExoticComponent<ComponentType> => lazy(loader);

const LoginPage = page(() => import('@/features/auth/LoginPage'));
const SignupPage = page(() => import('@/features/auth/SignupPage'));
const ResetPasswordPage = page(() => import('@/features/auth/ResetPasswordPage'));
const OnboardingPage = page(() => import('@/features/onboarding/OnboardingPage'));
const HomePage = page(() => import('@/features/home/HomePage'));
const SearchRidesPage = page(() => import('@/features/rides/SearchRidesPage'));
const RideDetailPage = page(() => import('@/features/rides/RideDetailPage'));
const OfferRidePage = page(() => import('@/features/offer/OfferRidePage'));
const MyRidesPage = page(() => import('@/features/my-rides/MyRidesPage'));
const MyRideDetailPage = page(() => import('@/features/my-rides/MyRideDetailPage'));
const PaymentsPage = page(() => import('@/features/payments/PaymentsPage'));
const MessagesPage = page(() => import('@/features/messages/MessagesPage'));
const ProfilePage = page(() => import('@/features/profile/ProfilePage'));
const AdminDashboardPage = page(() => import('@/features/admin/AdminDashboardPage'));
const AdminUsersPage = page(() => import('@/features/admin/AdminUsersPage'));
const AdminRidesPage = page(() => import('@/features/admin/AdminRidesPage'));
const AdminSettingsPage = page(() => import('@/features/admin/AdminSettingsPage'));
const AdminAuditPage = page(() => import('@/features/admin/AdminAuditPage'));
// Vitrine du design system : jamais incluse dans le build de production.
const DesignPage = import.meta.env.DEV ? page(() => import('./design/DesignPage')) : null;

const routes: RouteObject[] = [
  {
    errorElement: <RouteError />,
    children: [
      // Invités
      {
        element: <GuestOnly />,
        children: [
          {
            element: <AuthLayout />,
            children: [
              { path: '/login', element: <LoginPage /> },
              { path: '/signup', element: <SignupPage /> },
              { path: '/reset', element: <ResetPasswordPage /> },
            ],
          },
        ],
      },
      // Connectés
      {
        element: <RequireAuth />,
        children: [
          // Onboarding accessible même aux comptes inactifs (en attente de validation)
          { element: <FocusLayout />, children: [{ path: '/onboarding', element: <OnboardingPage /> }] },
          {
            element: <RequireActive />,
            children: [
          {
            element: <RequireOnboarding />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { path: '/', element: <HomePage /> },
                  { path: '/rides', element: <SearchRidesPage /> },
                  { path: '/rides/:rideId', element: <RideDetailPage /> },
                  { path: '/offer', element: <OfferRidePage /> },
                  { path: '/my-rides', element: <MyRidesPage /> },
                  { path: '/my-rides/:rideId', element: <MyRideDetailPage /> },
                  { path: '/payments', element: <PaymentsPage /> },
                  { path: '/messages', element: <MessagesPage /> },
                  { path: '/messages/:conversationId', element: <MessagesPage /> },
                  { path: '/profile', element: <ProfilePage /> },
                  {
                    path: '/admin',
                    element: <RequireAdmin />,
                    children: [
                      { index: true, element: <AdminDashboardPage /> },
                      { path: 'users', element: <AdminUsersPage /> },
                      { path: 'rides', element: <AdminRidesPage /> },
                      { path: 'settings', element: <AdminSettingsPage /> },
                      { path: 'audit', element: <AdminAuditPage /> },
                    ],
                  },
                ],
              },
            ],
          },
            ],
          },
        ],
      },
      // Vitrine du design system (développement uniquement)
      ...(DesignPage
        ? [{ path: '/design', element: <Suspense fallback={<SplashScreen />}><DesignPage /></Suspense> }]
        : []),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
