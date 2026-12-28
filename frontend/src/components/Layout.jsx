import { Navigate, Outlet, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Home, Search, User, LogOut, Share2, Sun, Moon } from 'lucide-react';

export function ProtectedRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)', color: 'var(--muted)' }}>
        <div className="flex items-center gap-3">
          <div className="h-5 w-5 rounded-full border-2 border-current/20 border-t-[var(--brand)] animate-spin" />
          <span>Loading ShareDrop...</span>
        </div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

export function PublicOnlyRoute() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}

export function AppShell() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const location = useLocation();

  const navItems = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/people', label: 'Find People', icon: Search },
    { to: '/profile', label: 'Profile', icon: User },
  ];

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6">
        <header className="flex items-center justify-between gap-4 pb-8">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl border flex items-center justify-center" style={{ background: 'rgba(45,140,255,0.12)', borderColor: 'rgba(45,140,255,0.25)' }}>
              <Share2 className="h-5 w-5 text-brand-400" />
            </div>
            <div>
              <div className="text-lg font-semibold tracking-tight">ShareDrop</div>
              <div className="text-xs muted">Simple P2P file sharing</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <nav className="hidden sm:flex items-center gap-1 rounded-xl border p-1" style={{ borderColor: 'var(--border)', background: 'var(--bg-elev-2)' }}>
              {navItems.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    `flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition ${isActive ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white hover:bg-white/[0.04]'}`
                  }
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </NavLink>
              ))}
            </nav>
            <button onClick={toggle} className="btn-secondary px-3 py-2" title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <div className="hidden md:flex items-center gap-2 pl-1 text-sm muted">
              <span className="max-w-[160px] truncate">@{user?.username}</span>
            </div>
            <button onClick={logout} className="btn-secondary px-3 py-2" title="Log out">
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main key={location.pathname} className="pb-24 sm:pb-8">
          <Outlet />
        </main>

        <nav className="sm:hidden fixed bottom-4 left-4 right-4 z-40 rounded-2xl border backdrop-blur p-1.5 flex items-center justify-around shadow-soft" style={{ borderColor: 'var(--border)', background: 'color-mix(in srgb, var(--bg-elev) 94%, transparent)' }}>
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 px-4 py-2 rounded-xl text-xs transition min-w-[72px] ${isActive ? 'bg-white/10 text-white' : 'text-white/55'}`
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
