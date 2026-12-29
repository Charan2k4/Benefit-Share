import { Building2, CalendarDays, ClipboardCheck, ClipboardList, HandHelping, History, House, KeyRound, MapPinHouse, Repeat, ScanSearch, UserCheck, UserRound, Users, UsersRound, Wallet } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { VolunteerInfoPage } from '@/assistance/VolunteerInfoPage'
import { LanguageSync } from '@/components/LanguageSync'
import { OnboardingRoute, ProtectedRoute, PublicOnlyRoute } from '@/components/routing/guards'
import { AuthProvider } from '@/contexts/AuthContext'
import { I18nProvider, useI18n } from '@/contexts/I18nContext'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { DeleteAccountPage } from '@/account/DeleteAccountPage'
import { LegalPage } from '@/legal/LegalPage'
import { ForgotPasswordPage, LostNumberPage, ResetPasswordPage } from '@/pages/AccountHelpPages'
import { LanguageGate } from '@/pages/ChooseLanguagePage'
import { ConnectPage } from '@/pages/ConnectPage'
import { DemoStartPage } from '@/pages/DemoStartPage'
import { LandingPage } from '@/pages/LandingPage'
import { LoginPage } from '@/pages/LoginPage'
import { OnboardingPage } from '@/pages/onboarding/OnboardingPage'
import { RegisterPage } from '@/pages/RegisterPage'
import { RegisterInvitedPage } from '@/pages/RegisterInvitedPage'
import { NotFoundPage, UnauthorizedPage } from '@/pages/StatusPages'
import { VerifyEmailPage } from '@/pages/VerifyEmailPage'
import { env } from '@/utils/env'

// Each role's screens load on demand, so a worker's phone never downloads
// the employer or society code.
const WorkerDashboard = lazy(() => import('@/dashboards/worker/WorkerDashboard').then((m) => ({ default: m.WorkerDashboard })))
const WorkerProfilePage = lazy(() => import('@/dashboards/worker/WorkerProfilePage').then((m) => ({ default: m.WorkerProfilePage })))
const EmployerDashboard = lazy(() => import('@/dashboards/employer/EmployerDashboard').then((m) => ({ default: m.EmployerDashboard })))
const EmployerProfilePage = lazy(() => import('@/dashboards/employer/EmployerProfilePage').then((m) => ({ default: m.EmployerProfilePage })))
const WorkPage = lazy(() => import('@/dashboards/worker/WorkPage').then((m) => ({ default: m.WorkPage })))
const EarningsPage = lazy(() => import('@/dashboards/worker/EarningsPage').then((m) => ({ default: m.EarningsPage })))
const OrganisationsPage = lazy(() => import('@/dashboards/worker/OrganisationsPage').then((m) => ({ default: m.OrganisationsPage })))
const RequestsPage = lazy(() => import('@/dashboards/employer/RequestsPage').then((m) => ({ default: m.RequestsPage })))
const WorkersPage = lazy(() => import('@/dashboards/employer/WorkersPage').then((m) => ({ default: m.WorkersPage })))
// Shared by worker and employer: the API checks that the viewer is a party to the employment.
const EmploymentDetailPage = lazy(() => import('@/employment/EmploymentDetailPage').then((m) => ({ default: m.EmploymentDetailPage })))
const EndWorkPage = lazy(() => import('@/employment/EndWorkPage').then((m) => ({ default: m.EndWorkPage })))
const TimelinePage = lazy(() => import('@/employment/TimelinePage').then((m) => ({ default: m.TimelinePage })))
const JobDaysPage = lazy(() => import('@/workdays/JobDaysPage').then((m) => ({ default: m.JobDaysPage })))
const WorkHistoryPage = lazy(() => import('@/employment/WorkHistoryPage').then((m) => ({ default: m.WorkHistoryPage })))
const PayPerHourPage = lazy(() => import('@/employment/PayPerHourPage').then((m) => ({ default: m.PayPerHourPage })))
const CalendarPage = lazy(() => import('@/workdays/CalendarPage').then((m) => ({ default: m.CalendarPage })))
const LeavePage = lazy(() => import('@/workdays/LeavePage').then((m) => ({ default: m.LeavePage })))
const HelpPage = lazy(() => import('@/help/HelpPage').then((m) => ({ default: m.HelpPage })))
const SchemesPage = lazy(() => import('@/help/SchemesPage').then((m) => ({ default: m.SchemesPage })))
const SchemePage = lazy(() => import('@/help/SchemePage').then((m) => ({ default: m.SchemePage })))
const QuestionsPage = lazy(() => import('@/help/QuestionsPage').then((m) => ({ default: m.QuestionsPage })))
const HelpMoneyPage = lazy(() => import('@/help/HelpPage').then((m) => ({ default: m.HelpMoneyPage })))
const PaperCopiesPage = lazy(() => import('@/files/PaperCopiesPage').then((m) => ({ default: m.PaperCopiesPage })))
const PapersPage = lazy(() => import('@/help/PapersPage').then((m) => ({ default: m.PapersPage })))
const MoneyPlanPage = lazy(() => import('@/plan/MoneyPlanPage').then((m) => ({ default: m.MoneyPlanPage })))
const SavingsPage = lazy(() => import('@/plan/SavingsPage').then((m) => ({ default: m.SavingsPage })))
const PassportPage = lazy(() => import('@/passport/PassportPage').then((m) => ({ default: m.PassportPage })))
const SharedPassportPage = lazy(() => import('@/passport/SharedPassportPage').then((m) => ({ default: m.SharedPassportPage })))
const MoneyHelpPage = lazy(() => import('@/assistance/MoneyHelpPage').then((m) => ({ default: m.MoneyHelpPage })))
const PaperHelpPage = lazy(() => import('@/assistance/PaperHelpPage').then((m) => ({ default: m.PaperHelpPage })))
const VolunteerPage = lazy(() => import('@/assistance/VolunteerPage').then((m) => ({ default: m.VolunteerPage })))
const EmploymentLetterPage = lazy(() => import('@/documents/DocumentPages').then((m) => ({ default: m.EmploymentLetterPage })))
const SalaryStatementPage = lazy(() => import('@/documents/DocumentPages').then((m) => ({ default: m.SalaryStatementPage })))
const NotificationsPage = lazy(() => import('@/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage })))
const SocietyDashboard = lazy(() => import('@/dashboards/society/SocietyDashboard').then((m) => ({ default: m.SocietyDashboard })))
const SocietyHomesPage = lazy(() => import('@/society/SocietyHomesPage').then((m) => ({ default: m.SocietyHomesPage })))
const SocietyWorkersPage = lazy(() => import('@/society/SocietyWorkersPage').then((m) => ({ default: m.SocietyWorkersPage })))
const SocietyWorkerPage = lazy(() => import('@/society/SocietyWorkerPage').then((m) => ({ default: m.SocietyWorkerPage })))
const SocietyReportPage = lazy(() => import('@/society/SocietyReportPage').then((m) => ({ default: m.SocietyReportPage })))
const SocietyProfilePage = lazy(() => import('@/dashboards/society/SocietyProfilePage').then((m) => ({ default: m.SocietyProfilePage })))

const AgencyDashboard = lazy(() => import('@/dashboards/agency/AgencyDashboard').then((m) => ({ default: m.AgencyDashboard })))
const AgencyWorkersPage = lazy(() => import('@/dashboards/agency/AgencyWorkersPage').then((m) => ({ default: m.AgencyWorkersPage })))
const AgencyPlacementsPage = lazy(() => import('@/dashboards/agency/AgencyPlacementsPage').then((m) => ({ default: m.AgencyPlacementsPage })))
const AgencyReplacementsPage = lazy(() => import('@/dashboards/agency/AgencyReplacementsPage').then((m) => ({ default: m.AgencyReplacementsPage })))
const AgencyTodayPage = lazy(() => import('@/dashboards/agency/AgencyTodayPage').then((m) => ({ default: m.AgencyTodayPage })))
const AgencyReportsPage = lazy(() => import('@/dashboards/agency/AgencyReportsPage').then((m) => ({ default: m.AgencyReportsPage })))
const AgencyProfilePage = lazy(() => import('@/dashboards/agency/AgencyProfilePage').then((m) => ({ default: m.AgencyProfilePage })))

// Office helpers of a society use its pages, as far as the administrator allows.
const HelpersPage = lazy(() => import('@/office/HelpersPage').then((m) => ({ default: m.HelpersPage })))
const OfficeLayout = lazy(() => import('@/office/OfficeLayout').then((m) => ({ default: m.OfficeLayout })))
const OfficeDashboard = lazy(() => import('@/office/OfficeDashboard').then((m) => ({ default: m.OfficeDashboard })))

// The BenefitShare team.
const OperatorDashboard = lazy(() => import('@/operator/OperatorDashboard').then((m) => ({ default: m.OperatorDashboard })))
const AgenciesPage = lazy(() => import('@/operator/AgenciesPage').then((m) => ({ default: m.AgenciesPage })))
const VolunteersPage = lazy(() => import('@/operator/VolunteersPage').then((m) => ({ default: m.VolunteersPage })))
const SocietiesPage = lazy(() => import('@/operator/SocietiesPage').then((m) => ({ default: m.SocietiesPage })))
const LostNumbersPage = lazy(() => import('@/operator/LostNumbersPage').then((m) => ({ default: m.LostNumbersPage })))
const AccountsPage = lazy(() => import('@/operator/AccountsPage').then((m) => ({ default: m.AccountsPage })))
const AccountPage = lazy(() => import('@/operator/AccountPage').then((m) => ({ default: m.AccountPage })))
const OperatorHistoryPage = lazy(() => import('@/operator/HistoryPage').then((m) => ({ default: m.HistoryPage })))

// The account itself: the same pages for every role.
const SimpleProfilePage = lazy(() => import('@/account/SimpleProfilePage').then((m) => ({ default: m.SimpleProfilePage })))
const NumbersPage = lazy(() => import('@/account/NumbersPage').then((m) => ({ default: m.NumbersPage })))
const CloseAccountPage = lazy(() => import('@/account/CloseAccountPage').then((m) => ({ default: m.CloseAccountPage })))

const iconClass = 'size-6'

/** Pages of workers, employers, societies and agencies, below their own address. */
const accountRoutes = (
  <>
    <Route path="volunteer" element={<VolunteerPage />} />
    <Route path="notifications" element={<NotificationsPage />} />
    <Route path="numbers" element={<NumbersPage />} />
    <Route path="close-account" element={<CloseAccountPage />} />
  </>
)

export function AppRoutes() {
  const { t } = useI18n()
  return (
    <Routes>
      {/* Entry pages: the first visit starts with choosing a language. */}
      <Route element={<LanguageGate><Outlet /></LanguageGate>}>
        <Route path="/" element={env.demoMode ? <DemoStartPage /> : <LandingPage />} />
        <Route path="/login" element={<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>} />
        <Route path="/register" element={<PublicOnlyRoute><RegisterPage /></PublicOnlyRoute>} />
        <Route path="/register/society" element={<RegisterInvitedPage key="administrator" kind="administrator" />} />
        <Route path="/register/office" element={<RegisterInvitedPage key="office_helper" kind="office_helper" />} />
        <Route path="/forgot-password" element={<PublicOnlyRoute><ForgotPasswordPage /></PublicOnlyRoute>} />
        <Route path="/lost-number" element={<PublicOnlyRoute><LostNumberPage /></PublicOnlyRoute>} />
        {/* Target of a household's QR code and WhatsApp link. */}
        <Route path="/connect/:code" element={<ConnectPage />} />
        <Route path="/volunteer" element={<VolunteerInfoPage />} />
      </Route>
      {/* Addresses that the app stores and people without an account open: no question comes first. */}
      <Route path="/privacy" element={<LegalPage page="privacy" />} />
      <Route path="/terms" element={<LegalPage page="terms" />} />
      <Route path="/delete-account" element={<DeleteAccountPage />} />
      {/* Targets of links in emails. */}
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/onboarding" element={<OnboardingRoute><OnboardingPage /></OnboardingRoute>} />

      <Route
        path="/worker"
        element={
          <ProtectedRoute roles={['worker']}>
            <DashboardLayout
              base="/worker"
              nav={[
                { to: '/worker/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/worker/work', label: t('nav.work'), icon: <KeyRound className={iconClass} aria-hidden /> },
                { to: '/worker/earnings', label: t('nav.money'), icon: <Wallet className={iconClass} aria-hidden /> },
                { to: '/worker/help', label: t('nav.help'), icon: <HandHelping className={iconClass} aria-hidden /> },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<WorkerDashboard />} />
        <Route path="work" element={<WorkPage />} />
        <Route path="work/:id" element={<EmploymentDetailPage />} />
        <Route path="work/:id/days/:month?" element={<JobDaysPage viewer="worker" />} />
        <Route path="work/:id/history" element={<TimelinePage />} />
        <Route path="work/:id/end" element={<EndWorkPage />} />
        <Route path="work-history" element={<WorkHistoryPage />} />
        <Route path="pay-per-hour" element={<PayPerHourPage />} />
        <Route path="calendar" element={<CalendarPage viewer="worker" />} />
        <Route path="leave" element={<LeavePage />} />
        <Route path="organisations" element={<OrganisationsPage />} />
        <Route path="earnings" element={<EarningsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="help/schemes" element={<SchemesPage />} />
        <Route path="help/schemes/:slug" element={<SchemePage />} />
        <Route path="help/questions" element={<QuestionsPage />} />
        <Route path="help/papers" element={<PapersPage />} />
        <Route path="help/copies" element={<PaperCopiesPage />} />
        <Route path="help/money" element={<HelpMoneyPage />} />
        <Route path="help/plan" element={<MoneyPlanPage />} />
        <Route path="help/savings" element={<SavingsPage />} />
        <Route path="help/passport" element={<PassportPage />} />
        <Route path="help/money-help" element={<MoneyHelpPage />} />
        <Route path="help/paper-help" element={<PaperHelpPage />} />
        <Route path="profile" element={<WorkerProfilePage />} />
        {accountRoutes}
      </Route>

      <Route
        path="/employer"
        element={
          <ProtectedRoute roles={['employer']}>
            <DashboardLayout
              base="/employer"
              nav={[
                { to: '/employer/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/employer/workers', label: t('nav.workers'), icon: <Users className={iconClass} aria-hidden /> },
                { to: '/employer/calendar', label: t('nav.calendar'), icon: <CalendarDays className={iconClass} aria-hidden /> },
                { to: '/employer/requests', label: t('nav.requests'), icon: <ClipboardCheck className={iconClass} aria-hidden /> },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<EmployerDashboard />} />
        <Route path="workers" element={<WorkersPage />} />
        <Route path="workers/:id" element={<EmploymentDetailPage />} />
        <Route path="workers/:id/days/:month?" element={<JobDaysPage viewer="employer" />} />
        <Route path="workers/:id/history" element={<TimelinePage />} />
        <Route path="workers/:id/end" element={<EndWorkPage />} />
        <Route path="calendar" element={<CalendarPage viewer="employer" />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="profile" element={<EmployerProfilePage />} />
        {accountRoutes}
      </Route>

      <Route
        path="/society"
        element={
          <ProtectedRoute roles={['society_admin']}>
            <DashboardLayout
              base="/society"
              nav={[
                { to: '/society/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/society/households', label: t('nav.homes'), icon: <MapPinHouse className={iconClass} aria-hidden /> },
                { to: '/society/workers', label: t('nav.agencyWorkers'), icon: <Users className={iconClass} aria-hidden /> },
                { to: '/society/report', label: t('nav.reports'), icon: <ClipboardList className={iconClass} aria-hidden /> },
                { to: '/society/helpers', label: t('nav.helpers'), short: t('nav.helpersShort'), icon: <UserCheck className={iconClass} aria-hidden /> },
                { to: '/society/profile', label: t('nav.society'), icon: <Building2 className={iconClass} aria-hidden />, wideOnly: true },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<SocietyDashboard />} />
        <Route path="households" element={<SocietyHomesPage />} />
        <Route path="workers" element={<SocietyWorkersPage />} />
        <Route path="workers/:id" element={<SocietyWorkerPage />} />
        <Route path="report" element={<SocietyReportPage />} />
        <Route path="helpers" element={<HelpersPage />} />
        <Route path="profile" element={<SocietyProfilePage />} />
        {accountRoutes}
      </Route>

      <Route
        path="/agency"
        element={
          <ProtectedRoute roles={['staffing_agency']}>
            <DashboardLayout
              base="/agency"
              nav={[
                { to: '/agency/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/agency/workers', label: t('nav.agencyWorkers'), icon: <Users className={iconClass} aria-hidden /> },
                { to: '/agency/placements', label: t('nav.placements'), short: t('nav.placementsShort'), icon: <MapPinHouse className={iconClass} aria-hidden /> },
                { to: '/agency/replacements', label: t('nav.replacements'), short: t('nav.replacementsShort'), icon: <Repeat className={iconClass} aria-hidden /> },
                { to: '/agency/working-today', label: t('nav.workingToday'), short: t('nav.workingTodayShort'), icon: <UsersRound className={iconClass} aria-hidden /> },
                { to: '/agency/reports', label: t('nav.reports'), icon: <ClipboardList className={iconClass} aria-hidden />, wideOnly: true },
                { to: '/agency/profile', label: t('nav.agency'), icon: <Building2 className={iconClass} aria-hidden />, wideOnly: true },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<AgencyDashboard />} />
        <Route path="workers" element={<AgencyWorkersPage />} />
        <Route path="placements" element={<AgencyPlacementsPage />} />
        <Route path="replacements" element={<AgencyReplacementsPage />} />
        <Route path="working-today" element={<AgencyTodayPage />} />
        <Route path="reports" element={<AgencyReportsPage />} />
        <Route path="profile" element={<AgencyProfilePage />} />
        {accountRoutes}
      </Route>

      <Route
        path="/office"
        element={
          <ProtectedRoute roles={['society_helper']}>
            <Suspense fallback={<FullPageSpinner />}>
              <OfficeLayout />
            </Suspense>
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<OfficeDashboard />} />
        <Route path="households" element={<SocietyHomesPage />} />
        <Route path="workers" element={<SocietyWorkersPage />} />
        <Route path="workers/:id" element={<SocietyWorkerPage />} />
        <Route path="report" element={<SocietyReportPage />} />
        <Route path="profile" element={<SimpleProfilePage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="close-account" element={<CloseAccountPage />} />
      </Route>

      <Route
        path="/volunteering"
        element={
          <ProtectedRoute roles={['volunteer']}>
            <DashboardLayout
              base="/volunteering"
              nav={[
                { to: '/volunteering/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/volunteering/profile', label: t('nav.profile'), icon: <UserRound className={iconClass} aria-hidden /> },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<VolunteerPage />} />
        <Route path="profile" element={<SimpleProfilePage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="numbers" element={<NumbersPage />} />
        <Route path="close-account" element={<CloseAccountPage />} />
      </Route>

      {/* The BenefitShare team. The server checks the role on every request; hiding these pages protects nothing. */}
      <Route
        path="/operator"
        element={
          <ProtectedRoute roles={['operator']}>
            <DashboardLayout
              base="/operator"
              nav={[
                { to: '/operator/dashboard', label: t('nav.home'), icon: <House className={iconClass} aria-hidden /> },
                { to: '/operator/agencies', label: t('operator.agencies'), short: t('nav.agenciesShort'), icon: <UsersRound className={iconClass} aria-hidden /> },
                { to: '/operator/volunteers', label: t('operator.volunteers'), short: t('nav.volunteersShort'), icon: <HandHelping className={iconClass} aria-hidden /> },
                { to: '/operator/societies', label: t('operator.societiesTitle'), short: t('nav.societiesShort'), icon: <Building2 className={iconClass} aria-hidden /> },
                { to: '/operator/accounts', label: t('operator.accounts'), short: t('nav.accountsShort'), icon: <ScanSearch className={iconClass} aria-hidden /> },
                { to: '/operator/lost-numbers', label: t('operator.lostNumbersTitle'), icon: <KeyRound className={iconClass} aria-hidden />, wideOnly: true },
                { to: '/operator/history', label: t('operator.history'), icon: <History className={iconClass} aria-hidden />, wideOnly: true },
              ]}
            />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<OperatorDashboard />} />
        <Route path="agencies" element={<AgenciesPage />} />
        <Route path="volunteers" element={<VolunteersPage />} />
        <Route path="societies" element={<SocietiesPage />} />
        <Route path="lost-numbers" element={<LostNumbersPage />} />
        <Route path="accounts" element={<AccountsPage />} />
        <Route path="accounts/:id" element={<AccountPage />} />
        <Route path="history" element={<OperatorHistoryPage />} />
        <Route path="profile" element={<SimpleProfilePage />} />
        <Route path="notifications" element={<NotificationsPage />} />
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

      {/* An Employment Passport that a worker shared. The link is the key, so there is no login. */}
      <Route
        path="/passport/:token"
        element={
          <Suspense fallback={<FullPageSpinner />}>
            <SharedPassportPage />
          </Suspense>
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
