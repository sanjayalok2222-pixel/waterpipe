import { lazy, Suspense, useEffect, useState } from 'react';
import { api } from './api';
import { AlertBanner } from './components/AlertBanner';
import { Sidebar, type PageRoute } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { useTelemetry } from './hooks/useTelemetry';
import { DashboardPage } from './pages/DashboardPage';
import type { AdminUser } from './types';

// Lazy-load secondary pages so initial Dashboard loads super fast
const AdminLoginPage = lazy(() => import('./pages/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const ControlPanelPage = lazy(() => import('./pages/ControlPanelPage').then((m) => ({ default: m.ControlPanelPage })));
const HistoryPage = lazy(() => import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const PAGE_META: Record<PageRoute, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Real-Time Water Flow Dashboard',
    subtitle: 'Connect ESP32 via Wi-Fi IP Address or USB Serial · live dual-motor alarm monitoring',
  },
  control: {
    title: 'Hardware Control Panel',
    subtitle: 'Live Motor 1/2 pump relays, ESP32 buzzer controls, threshold sync & raw diagnostics',
  },
  history: {
    title: 'Water Consumption History',
    subtitle: 'Permanent hourly, daily, and overall consumption records stored locally',
  },
  alerts: {
    title: 'Warning & Alarm Console',
    subtitle: 'Motor 2 low-flow alarm history, buzzer events & Telegram delivery logs',
  },
  settings: {
    title: 'Administrator System Settings',
    subtitle: 'Configure ESP32 IP Address, USB Web Serial, Telegram Alerts & motor thresholds',
  },
  login: {
    title: 'Administrator Access',
    subtitle: 'Authenticate to configure alerts, mobile numbers & hardware settings',
  },
};

export function App() {
  const [activePage, setActivePage] = useState<PageRoute>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState<AdminUser | null>(null);

  const {
    telemetry,
    serial,
    savedIp,
    soundEnabled,
    setSoundEnabled,
    chartPoints,
    latestAlerts,
    unackedCount,
    toastAlert,
    webSerialSupported,
    connectWifi,
    connectUsb,
    disconnectUsb,
    turnOffAlarm,
    resetEsp32Usb,
    dismissToast,
    refreshAlerts,
    refreshBootstrap,
  } = useTelemetry();

  useEffect(() => {
    api
      .getCurrentUser()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null));
  }, []);

  const handleNavigate = (page: PageRoute) => {
    if (page === 'settings' && !user) {
      setActivePage('login');
      return;
    }
    setActivePage(page);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      if (activePage === 'settings') setActivePage('dashboard');
    }
  };

  const handleQuickConnectUsb = (baudRate?: number) => {
    void connectUsb(baudRate).catch(() => {
      // error surfaced in serial.lastError banner
    });
  };

  const handleQuickDisconnect = () => {
    void disconnectUsb();
  };

  const meta = PAGE_META[activePage];
  const siteAlarmClass =
    telemetry.systemStatus === 'CRITICAL'
      ? 'site-critical-blink'
      : telemetry.systemStatus === 'WARNING'
        ? 'site-warning-blink'
        : '';

  return (
    <div className={`scada-grid-bg flex min-h-screen bg-[#070c14] text-slate-100 ${siteAlarmClass}`}>
      <Sidebar
        activePage={activePage}
        onNavigate={handleNavigate}
        unackedCount={unackedCount}
        serial={serial}
        hardwareConnected={telemetry.hardwareConnected}
        user={user}
        onLogout={() => void handleLogout()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={meta.title}
          subtitle={meta.subtitle}
          systemStatus={telemetry.systemStatus}
          hardwareConnected={telemetry.hardwareConnected}
          serial={serial}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((prev) => !prev)}
          onDisconnect={handleQuickDisconnect}
          unackedCount={unackedCount}
          onOpenMenu={() => setMobileMenuOpen(true)}
          onOpenAlerts={() => handleNavigate('alerts')}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <AlertBanner
            telemetry={telemetry}
            toastAlert={toastAlert}
            onTurnOffAlarm={() => void turnOffAlarm()}
            onDismissToast={dismissToast}
            onOpenAlerts={() => handleNavigate('alerts')}
          />

          {activePage === 'dashboard' && (
            <DashboardPage
              telemetry={telemetry}
              serial={serial}
              savedIp={savedIp}
              chartPoints={chartPoints}
              latestAlerts={latestAlerts}
              onConnectWifi={connectWifi}
              onConnectUsb={handleQuickConnectUsb}
              onResetEsp32={() => void resetEsp32Usb()}
              onTurnOffAlarm={turnOffAlarm}
              onDisconnectUsb={handleQuickDisconnect}
              onGoToSettings={() => handleNavigate(user ? 'settings' : 'login')}
              onGoToControl={() => handleNavigate('control')}
              onGoToHistory={() => handleNavigate('history')}
              onGoToAlerts={() => handleNavigate('alerts')}
            />
          )}

          <Suspense
            fallback={
              <div className="panel-card flex items-center justify-center rounded-2xl p-12 text-xs text-slate-400">
                Loading view…
              </div>
            }
          >
            {activePage === 'control' && (
              <ControlPanelPage
                telemetry={telemetry}
                serial={serial}
                savedIp={savedIp}
                webSerialSupported={webSerialSupported}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((prev) => !prev)}
                onConnectWifi={connectWifi}
                onConnectUsb={() => connectUsb()}
                onDisconnect={disconnectUsb}
                onSettingsChanged={refreshBootstrap}
              />
            )}

            {activePage === 'history' && <HistoryPage />}

            {activePage === 'alerts' && (
              <AlertsPage
                user={user}
                onAlertAcknowledged={() => refreshAlerts()}
                onGoToLogin={() => handleNavigate('login')}
              />
            )}

            {activePage === 'login' && (
              <AdminLoginPage
                onSuccess={(loggedInUser) => {
                  setUser(loggedInUser);
                  setActivePage('settings');
                }}
              />
            )}

            {activePage === 'settings' && user && (
              <SettingsPage
                user={user}
                serial={serial}
                savedIp={savedIp}
                webSerialSupported={webSerialSupported}
                onConnectWifi={connectWifi}
                onConnectUsb={connectUsb}
                onDisconnectUsb={disconnectUsb}
                onSettingsChanged={refreshBootstrap}
              />
            )}
          </Suspense>
        </main>

        <footer className="border-t border-slate-800/70 px-6 py-3 text-center text-[11px] text-slate-500">
          AquaPulse SCADA · Smart Water Flow Monitoring &amp; Management System · ESP32 Wi-Fi IP &amp; Web Serial USB
        </footer>
      </div>
    </div>
  );
}

export default App;
