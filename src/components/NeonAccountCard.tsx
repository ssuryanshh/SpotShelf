import { useState } from 'react';
import { CheckCircle2, Loader2, LogOut, ShieldCheck, User } from 'lucide-react';
import { authClient, type NeonSessionUser } from '../lib/neonAuth';

interface NeonAccountCardProps {
  user: NeonSessionUser | null;
  onUserChange: (user: NeonSessionUser | null) => void;
  onNotify: (msg: string) => void;
}

export function NeonAccountCard({ user, onUserChange, onNotify }: NeonAccountCardProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const client = authClient;
  if (!client) {
    return (
      <div className="rounded-2xl border border-[#E8E0D3] bg-[#FBF8F3] p-4 text-xs text-[#6B6358]">
        Cloud account sign-in is currently unavailable. Your saved spots are stored safely on this device.
      </div>
    );
  }

  if (user) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#b9d9c6] bg-[#E6F0EA] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#2D5A43] text-white">
            <User className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#1F4230]">
              {user.name || user.email}
              <CheckCircle2 className="h-4 w-4 text-[#2D5A43]" />
            </div>
            <div className="text-xs text-[#2D5A43]">{user.email} · Synced across devices</div>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await client.signOut();
              onUserChange(null);
              onNotify('Signed out.');
            } catch {
              setError('Could not sign out.');
            }
            setBusy(false);
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#2D5A43]/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1F4230] hover:bg-[#F3EDE2]"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res =
        mode === 'signup'
          ? await client.signUp.email({
              email: email.trim(),
              password,
              name: name.trim() || email.split('@')[0],
            })
          : await client.signIn.email({
              email: email.trim(),
              password,
            });

      const err = (res as { error?: { message?: string } })?.error;
      if (err) {
        setError(err.message || 'Authentication failed.');
      } else {
        const u = (res as { data?: { user?: NeonSessionUser } })?.data?.user;
        if (u) {
          onUserChange(u);
          onNotify(mode === 'signup' ? 'Account created & signed in!' : 'Welcome back!');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication request failed.');
    }
    setBusy(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl border border-[#E8E0D3] bg-[#FBF8F3] p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#1E1B16]">
          <ShieldCheck className="h-4 w-4 text-[#C8553D]" />
          {mode === 'signin' ? 'Sign in to sync your shelf' : 'Create your SpotShelf account'}
        </div>
        <button
          type="button"
          onClick={() => {
            setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
            setError('');
          }}
          className="text-xs font-semibold text-[#C8553D] hover:underline"
        >
          {mode === 'signin' ? 'Need an account?' : 'Have an account?'}
        </button>
      </div>

      {mode === 'signup' && (
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          className="w-full rounded-xl border border-[#E8E0D3] bg-white px-3 py-2 text-xs outline-none focus:border-[#C8553D]"
        />
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="w-full rounded-xl border border-[#E8E0D3] bg-white px-3 py-2 text-xs outline-none focus:border-[#C8553D]"
        />
        <input
          type="password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password (8+ chars)"
          className="w-full rounded-xl border border-[#E8E0D3] bg-white px-3 py-2 text-xs outline-none focus:border-[#C8553D]"
        />
      </div>

      {error && <p className="text-xs font-medium text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1B16] px-4 py-2 text-xs font-semibold text-white hover:bg-[#353028] disabled:opacity-50"
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {mode === 'signin' ? 'Sign In' : 'Create Account'}
      </button>
    </form>
  );
}
