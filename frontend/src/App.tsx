import { Briefcase, Building2, ClipboardCheck, House, LayoutDashboard, UserRound, Users, Wallet } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LanguageSync } from '@/components/LanguageSync'
import { OnboardingRoute, ProtectedRoute, PublicOnlyRoute } from '@/components/routing/guards'
import { AuthProvider } from '@/contexts/AuthContext'
import { I18nProvider, useI18n } from '@/contexts/I18nContext'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { LandingPage } from '@/pages/LandingPage'
import { LoginPage } from '@/pages/LoginPage'
import { OnboardingPage } from '@/pages/OnboardingPage'
import { RegisterPage } from '@/pages/RegisterPage'
import { RegisterSocietyAdminPage } from '@/pages/RegisterSocietyAdminPage'
import { NotFoundPage, UnauthorizedPage } from '@/pages/StatusPages'
import { VerifyEmailPage } from '@/pages/VerifyEmailPage'

// Each role's screens load on demand, so a worker's phone never downloads
// the employer or society code.
const WorkerDashboard = lazy(() => import('@/dashboards/worker/WorkerDashboard').then((m) => ({ default: m.WorkerDashboard })))
const WorkerProfilePage = lazy(() => import('@/dashboards/worker/WorkerProfilePage').then((m) => ({ default: m.WorkerProfilePage })))
const EmployerDashboard = lazy(() => import('@/dashboards/employer/EmployerDashboard').then((m) => ({ default: m.EmployerDashboard })))
const EmployerProfilePage = lazy(() => import('@/dashboards/employer/EmployerProfilePage').then((m) => ({ default: m.EmployerProfilePage })))
const WorkPage = lazy(() => import('@/dashboards/worker/WorkPage').then((m) => ({ default: m.WorkPage })))
const EarningsPage = lazy(() => import('@/dashboards/worker/EarningsPage').then((m) => ({ default: m.EarningsPage })))
const RequestsPage = lazy(() => import('@/dashboards/employer/RequestsPage').then((m) => ({ default: m.RequestsPage })))
const WorkersPage = lazy(() => import('@/dashboards/employer/WorkersPage').then((m) => ({ default: m.WorkersPage })))
// Shared by worker and employer: the API checks that the viewer is a party to the employment.
const EmploymentDetailPage = lazy(() => import('@/employment/EmploymentDetailPage').then((m) => ({ default: m.EmploymentDetailPage })))
const EmploymentLetterPage = lazy(() => import('@/documents/DocumentPages').then((m) => ({ default: m.EmploymentLetterPage })))
const SalaryStatementPage = lazy(() => import('@/documents/DocumentPages').then((m) => ({ default: m.SalaryStatementPage })))
const SocietyDashboard = lazy(() => import('@/dashboards/society/SocietyDashboard').then((m) => ({ default: m.SocietyDashboard })))
const SocietyProfilePage = lazy(() => import('@/dashboards/society/SocietyProfilePage').then((m) => ({ default: m.SocietyProfilePage })))

const iconClass = 'size-6'

export function AppRoutes() {
  const { t } = useI18n()
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>} />
      <Route path="/register" element={<PublicOnlyRoute><RegisterPage /></PublicOnlyRoute>} />
      <Route path="/register/society" element={<RegisterSocietyAdminPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/onboarding" element={<OnboardingRoute><OnboardingPage /></OnboardingRoute>} />

      <Route
        path="/worker"
        element={
          <ProtectedRoute roles={['worker']}>
            <DashboardLayout
              comfortable
              roleLabel={t('roles.worker')}
              nav={[
                { to: '/worker/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/worker/work', label: t('nav.work'), icon: <Briefcase className={iconClass} aria-hidden /> },
                { to: '/worker/earnings', label: t('nav.earnings'), icon: <Wallet className={iconClass} aria-hidden /> },
                { to: '/worker/profile', label: t('nav.profile'), icon: <UserRound className={iconClass} aria-hidden /> },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<WorkerDashboard />} />
        <Route path="work" element={<WorkPage />} />
        <Route path="work/:id" element={<EmploymentDetailPage />} />
        <Route path="earnings" element={<EarningsPage />} />
        <Route path="profile" element={<WorkerProfilePage />} />
      </Route>

      <Route
        path="/employer"
        element={
          <ProtectedRoute roles={['employer']}>
            <DashboardLayout
              roleLabel={t('roles.employer')}
              nav={[
                { to: '/employer/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/employer/workers', label: t('nav.workers'), icon: <Users className={iconClass} aria-hidden /> },
                { to: '/employer/requests', label: t('nav.requests'), icon: <ClipboardCheck className={iconClass} aria-hidden /> },
                { to: '/employer/profile', label: t('nav.household'), icon: <UserRound className={iconClass} aria-hidden /> },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<EmployerDashboard />} />
        <Route path="workers" element={<WorkersPage />} />
        <Route path="workers/:id" element={<EmploymentDetailPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="profile" element={<EmployerProfilePage />} />
      </Route>

      <Route
        path="/society"
        element={
          <ProtectedRoute roles={['society_admin']}>
            <DashboardLayout
              roleLabel={t('roles.society_admin')}
              nav={[
                { to: '/society/dashboard', label: t('nav.overview'), icon: <LayoutDashboard className={iconClass} aria-hidden /> },
                { to: '/society/profile', label: t('nav.society'), icon: <Building2 className={iconClass} aria-hidden /> },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<SocietyDashboard />} />
        <Route path="profile" element={<SocietyProfilePage />} />
      </Route>

      {/* Printable documents: no dashboard chrome, so the page prints cleanly. */}
      <Route
        path="/documents/employment/:id/letter"
        element={
          <ProtectedRoute roles={['worker', 'employer']}>
            <Suspense fallback={<FullPageSpinner />}>
              <EmploymentLetterPage />
            </Suspense>
          </ProtectedRoute>
        }
      />
      <Route
        path="/documents/employment/:id/statement/:month"
        element={
          <ProtectedRoute roles={['worker', 'employer']}>
            <Suspense fallback={<FullPageSpinner />}>
              <SalaryStatementPage />
            </Suspense>
          </ProtectedRoute>
        }
      />

      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <LanguageSync />
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </I18nProvider>
  )
}
