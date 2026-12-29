import {
  Activity,
  Bell,
  Clock3,
  Droplets,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  Sliders,
  Usb,
  X,
} from 'lucide-react';
import type { AdminUser, SerialStatusInfo } from '../types';

export type PageRoute = 'dashboard' | 'control' | 'history' | 'alerts' | 'settings' | 'login';

interface SidebarProps {
  activePage: PageRoute;
  onNavigate: (page: PageRoute) => void;
  unackedCount: number;
  serial: SerialStatusInfo;
  hardwareConnected: boolean;
  user: AdminUser | null;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activePage,
  onNavigate,
  unackedCount,
  serial,
  hardwareConnected,
  user,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: Array<{
    id: PageRoute;
    label: string;
    subtitle: string;
    icon: typeof Activity;
    badge?: number;
    requiresAdmin?: boolean;
  }> = [
    { id: 'dashboard', label: 'Live Dashboard', subtitle: 'Motors & Gauges', icon: Activity },
    { id: 'control', label: 'Control Panel', subtitle: 'Relays · Buzzer · ESP32', icon: Sliders },
    { id: 'history', label: 'Water Consumption History', subtitle: 'Hourly · Daily · Total', icon: Clock3 },
    { id: 'alerts', label: 'Warning & Alarms', subtitle: 'Events & Telegram Log', icon: Bell, badge: unackedCount },
    {
      id: user ? 'settings' : 'login',
      label: user ? 'Admin Settings' : 'Admin Login',
      subtitle: user ? 'Telegram · ESP32 · Limits' : 'Secure Access',
      icon: user ? Settings : Lock,
    },
  ];

  const handleSelect = (id: PageRoute) => {
    onNavigate(id);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed top-0 left-0 z-50 flex h-screen w-72 flex-col border-r border-slate-800/90 bg-[#0a111c] transition-transform duration-200 lg:sticky lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/35 bg-gradient-to-br from-cyan-500/25 to-teal-500/15 text-cyan-300 shadow-[0_0_20px_rgba(6,182,212,0.2)]">
              <Droplets className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-100">
                AquaPulse <span className="text-cyan-400">SCADA</span>
              </div>
              <div className="text-[10px] font-medium tracking-widest text-slate-500 uppercase">
                Smart Water Monitor
              </div>
            </div>
          </div>
          <button
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
          <div className="px-3 pb-1 text-[10px] font-semibold tracking-widest text-slate-500 uppercase">
            Control Center
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activePage === item.id ||
              (item.id === 'settings' && activePage === 'settings') ||
              (item.id === 'login' && activePage === 'login');

            return (
              <button
                key={item.id}
                onClick={() => handleSelect(item.id)}
                className={`group flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                  isActive
                    ? 'border border-cyan-500/35 bg-gradient-to-r from-cyan-500/15 to-teal-500/5 text-cyan-100 shadow-[inset_0_1px_0_rgba(34,211,238,0.12)]'
                    : 'border border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-slate-100'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                      isActive
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'bg-slate-800/80 text-slate-400 group-hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-[13px] font-medium leading-tight">{item.label}</div>
                    <div className="text-[10px] text-slate-500">{item.subtitle}</div>
                  </div>
                </div>

                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-950">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Hardware Link Card */}
        <div className="border-t border-slate-800/80 p-4 space-y-3">
          <div className="rounded-xl border border-slate-800 bg-[#0d1522] p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <Usb className="h-3.5 w-3.5 text-cyan-400" />
                ESP32 USB Link
              </span>
              <span
                className={`h-2 w-2 rounded-full ${
                  hardwareConnected
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                    : serial.connected
                      ? 'bg-amber-400'
                      : 'bg-slate-500'
                }`}
              />
            </div>
            <div className="mt-2 font-mono text-[11px] font-semibold truncate">
              {hardwareConnected ? (
                <span className="text-emerald-300">CONNECTED · {serial.portPath ?? 'ESP32'}</span>
              ) : serial.connected ? (
                <span className="text-amber-300">WAITING · {serial.portPath ?? 'ESP32'}</span>
              ) : (
                <span className="text-slate-400">DISCONNECTED</span>
              )}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {serial.mode === 'wifi'
                ? `Wi-Fi IP · ${serial.latencyMs ?? '--'}ms · Pkts: ${serial.packetsReceived}`
                : `Baud ${serial.baudRate} · Pkts: ${serial.packetsReceived} · RX: ${(serial.rxBytes ?? 0).toLocaleString()}B`}
            </div>
            {serial.connected && (serial.lastRawLines?.length ?? 0) > 0 && serial.packetsReceived === 0 && (
              <pre className="mt-1.5 max-h-20 overflow-y-auto rounded bg-black/60 p-1.5 font-mono text-[9px] leading-snug text-amber-300 whitespace-pre-wrap break-all">
                {serial.lastRawLines?.slice(-5).join('\n')}
              </pre>
            )}
          </div>

          {user && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-100">{user.username}</div>
                  <div className="text-[10px] text-emerald-300/80">Administrator</div>
                </div>
              </div>
              <button
                onClick={onLogout}
                title="Sign out"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-red-300"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
