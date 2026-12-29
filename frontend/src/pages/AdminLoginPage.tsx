import { useState, type FormEvent } from 'react';
import { Droplets, KeyRound, Lock, ShieldCheck, User } from 'lucide-react';
import { api } from '../api';
import type { AdminUser } from '../types';

interface AdminLoginPageProps {
  onSuccess: (user: AdminUser) => void;
}

export function AdminLoginPage({ onSuccess }: AdminLoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await api.login(username.trim(), password);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="animate-fade-in mx-auto flex max-w-md flex-col items-center py-8 sm:py-14">
      <div className="panel-card w-full rounded-2xl p-6 sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-500/35 bg-cyan-500/15 text-cyan-300 shadow-[0_0_24px_rgba(6,182,212,0.2)]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-100">Administrator Sign In</h2>
          <p className="mt-1 text-xs text-slate-400">
            Secure access to ESP32 USB settings, Motor thresholds, and Fast2SMS mobile alerts.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Username</label>
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full rounded-xl border border-slate-700/80 bg-[#080f1a] py-2.5 pr-4 pl-10 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/40 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Password</label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter administrator password"
                className="w-full rounded-xl border border-slate-700/80 bg-[#080f1a] py-2.5 pr-4 pl-10 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/40 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-950/40 transition hover:brightness-110 disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Authenticating…' : 'Sign In securely'}
          </button>
        </form>

        <div className="mt-6 rounded-xl border border-slate-800 bg-[#080f1a]/80 p-3 text-[11px] leading-relaxed text-slate-400">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300">
            <Droplets className="h-3.5 w-3.5 text-cyan-400" />
            Security Notice
          </div>
          Sessions use salted <code className="text-cyan-300">scrypt</code> password hashing, HMAC-SHA256 signed JWTs in{' '}
          <code className="text-cyan-300">HttpOnly</code> cookies, and login rate-limiting. Configure initial credentials in{' '}
          <code className="text-slate-200">.env</code> (see <code className="text-slate-200">README.md</code>).
        </div>
      </div>
    </div>
  );
}
