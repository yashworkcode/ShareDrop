import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Eye, EyeOff, Share2, Sun, Moon } from 'lucide-react';

export default function RegisterPage() {
  const { register } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', email: '', password: '', confirmPassword: '' });
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(form.username)) { setError('Username must be 3-24 characters (letters, numbers, underscores).'); return; }
    if (!/^[^\s@]+@gmail\.com$/i.test(form.email)) { setError('Please use a valid Gmail address (example@gmail.com).'); return; }
    if (form.password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (form.password !== form.confirmPassword) { setError('Passwords do not match.'); return; }
    setLoading(true);
    try {
      await register(form);
      navigate('/');
    } catch (err) {
      setError(err.message || 'Could not create account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <div className="absolute top-5 right-5">
        <button onClick={toggle} className="btn-secondary px-3 py-2" aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
      <div className="w-full max-w-md">
        <div className="mb-10 text-center">
          <div className="mx-auto mb-5 h-12 w-12 rounded-2xl border flex items-center justify-center" style={{ background: 'rgba(45,140,255,0.12)', borderColor: 'rgba(45,140,255,0.25)' }}>
            <Share2 className="h-6 w-6 text-brand-400" />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">Create your account</h1>
          <p className="mt-2 muted">Start sharing files directly with people you trust.</p>
        </div>

        <div className="panel p-6 sm:p-7">
          <form onSubmit={onSubmit} className="space-y-5">
            <div>
              <label className="label" htmlFor="username">Username</label>
              <input id="username" className="input" placeholder="your_name" value={form.username} onChange={set('username')} autoComplete="username" required />
              <p className="mt-2 text-xs muted">Letters, numbers, and underscores only.</p>
            </div>
            <div>
              <label className="label" htmlFor="email">Gmail address</label>
              <input id="email" type="email" className="input" placeholder="you@gmail.com" value={form.email} onChange={set('email')} autoComplete="email" required />
              <p className="mt-2 text-xs muted">We accept Gmail-format addresses, but this version does not verify mailbox ownership.</p>
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <div className="relative">
                <input id="password" type={showPw ? 'text' : 'password'} className="input pr-11" placeholder="At least 8 characters" value={form.password} onChange={set('password')} autoComplete="new-password" required />
                <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 muted" aria-label={showPw ? 'Hide password' : 'Show password'}>
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="confirmPassword">Confirm password</label>
              <div className="relative">
                <input id="confirmPassword" type={showConfirm ? 'text' : 'password'} className="input pr-11" placeholder="Re-enter your password" value={form.confirmPassword} onChange={set('confirmPassword')} autoComplete="new-password" required />
                <button type="button" onClick={() => setShowConfirm((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 muted" aria-label={showConfirm ? 'Hide password' : 'Show password'}>
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

            <button type="submit" className="btn-primary w-full" disabled={loading}>
              {loading ? 'Creating account...' : 'Create account'}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-sm muted">
          Already have an account?{' '}
          <Link to="/login" className="text-brand-400 hover:opacity-90 font-medium">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
