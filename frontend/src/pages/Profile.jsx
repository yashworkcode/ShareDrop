import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTransfer } from '../context/TransferContext';
import { User, Mail, Calendar, Shield, Wifi, WifiOff, Save } from 'lucide-react';

export default function ProfilePage() {
  const { user, updateUsername } = useAuth();
  const { socketConnected, showNotice } = useTransfer();
  const [username, setUsername] = useState(user?.username || '');
  const [saving, setSaving] = useState(false);

  const created = user?.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—';

  const onSave = async (e) => {
    e.preventDefault();
    const next = username.trim();
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(next)) {
      showNotice('error', 'Username must be 3-24 characters (letters, numbers, underscores).');
      return;
    }
    setSaving(true);
    try {
      const res = await updateUsername(next);
      showNotice('info', res?.note || 'Profile updated.');
    } catch (err) {
      showNotice('error', err.message || 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">Profile</h1>
        <p className="mt-2 text-white/50">Your ShareDrop account details.</p>
      </div>

      <div className="panel p-6">
        <div className="flex items-center gap-4 mb-6 pb-6 border-b border-white/10">
          <div className="h-14 w-14 rounded-2xl bg-brand-500/15 border border-brand-500/30 flex items-center justify-center text-lg font-semibold text-brand-300">
            {(user?.username || 'U').slice(0, 2).toUpperCase()}
          </div>
          <div>
            <div className="text-lg font-semibold text-white">@{user?.username}</div>
            <div className="text-sm text-white/45">ShareDrop member</div>
          </div>
        </div>

        <div className="space-y-4">
          <Row icon={User} label="Username" value={`@${user?.username || '—'}`} />
          <Row icon={Mail} label="Gmail address" value={user?.email || '—'} />
          <Row icon={Calendar} label="Joined" value={created} />
          <Row
            icon={socketConnected ? Wifi : WifiOff}
            label="Connection"
            value={socketConnected ? 'Online' : 'Offline'}
            valueClass={socketConnected ? 'text-emerald-300' : 'text-amber-300'}
          />
        </div>
      </div>

      <form onSubmit={onSave} className="panel p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Edit profile</h2>
          <p className="text-sm text-white/45 mt-1">Change your username. Email changes are not enabled in this version.</p>
        </div>
        <div>
          <label className="label" htmlFor="username">Username</label>
          <input id="username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="your_name" />
        </div>
        <button type="submit" className="btn-primary" disabled={saving}>
          <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save changes'}
        </button>
      </form>

      <div className="panel p-5">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center flex-shrink-0">
            <Shield className="h-4 w-4 text-white/60" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Privacy & security</h2>
            <p className="mt-1 text-sm text-white/45 leading-relaxed">
              Your email address is not shown in public search results. File transfers happen directly between devices using WebRTC; the server only coordinates signaling and requests. ShareDrop validates Gmail address format but does not verify mailbox ownership.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ icon: Icon, label, value, valueClass = 'text-white' }) {
  return (
    <div className="flex items-center gap-4">
      <div className="h-9 w-9 rounded-lg bg-white/[0.03] flex items-center justify-center flex-shrink-0">
        <Icon className="h-4 w-4 text-white/50" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-white/40">{label}</div>
        <div className={`text-sm ${valueClass} truncate`}>{value}</div>
      </div>
    </div>
  );
}
