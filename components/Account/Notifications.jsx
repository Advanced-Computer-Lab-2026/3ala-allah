// Req 5: view in-app notifications (newest first) and mark them as read.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage, formatDateTime } from '../Catalogue/api';
import './account.css';

// The page a notification is about, for the signed-in role (null when there is nothing to open). Notifications are
// stored as text only, so the topic is read from the message; the first matching rule wins.
const LINKS = [
  [/refund|deferred charge|cancellation|financial/i, { COORDINATOR: '/financial-records', ADMIN: '/financial-records', STUDENT: '/payments' }],
  [/extra[- ]hours/i, { ADVISOR: '/extra-hours', COORDINATOR: '/extra-hours', STUDENT: '/extra-hours' }],
  [/slot[- ]change/i, { ADVISOR: '/slot-changes', COORDINATOR: '/slot-changes', STUDENT: '/schedule' }],
  [/graduation plan/i, { ADVISOR: '/graduation-plans', COORDINATOR: '/graduation-plans', STUDENT: '/graduation' }],
  [/exit[- ]exam/i, { ADVISOR: '/exit-exams', COORDINATOR: '/exit-exams', STUDENT: '/graduation' }],
  [/removal request/i, { ADVISOR: '/removal-requests', COORDINATOR: '/removal-requests' }],
  [/swap/i, { STUDENT: '/swap-groups' }],
  [/assigned|advising student/i, { ADVISOR: '/advising-students' }],
  [/your advisor|is now your advisor/i, { STUDENT: '/my-advising' }],
  [/schedule/i, { STUDENT: '/schedule', COORDINATOR: '/pending-work', ADVISOR: '/advising-students' }],
];
export function notificationLink(message, role) {
  for (const [pattern, byRole] of LINKS) if (pattern.test(message)) return byRole[role] ?? null;
  return null;
}

export default function Notifications() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [role, setRole] = useState(null);
  useEffect(() => { api.get('/auth/me').then((res) => setRole(res.data.user?.role ?? null)).catch(() => {}); }, []);

  useEffect(() => {
    let active = true;
    const load = () => api.get('/notifications')
      .then(res => { if (active) { setItems(res.data.notifications); setError(''); } })
      .catch(err => { if (active) { setError(errorMessage(err)); setItems(prev => prev ?? []); } });
    void load();
    const timer = setInterval(load, 60000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const markRead = async (id) => {
    setBusyId(id); setError('');
    try {
      await api.patch(`/notifications/${id}/read`);
      setItems((prev) => prev.map((n) => (n.notification_id === id ? { ...n, is_read: true } : n)));
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusyId(''); }
  };

  if (items === null) return <div className="acc-page"><p className="acc-muted">Loading notifications…</p></div>;
  const unread = items.filter((n) => !n.is_read).length;

  return (
    <div className="acc-page">
      <h1 className="acc-title">
        Notifications{unread > 0 && <span className="acc-count">{unread} new</span>}
      </h1>
      {error && <p className="acc-error">{error}</p>}
      {items.length === 0 && !error && <p className="acc-muted">You have no notifications.</p>}
      <ul className="acc-list">
        {items.map((n) => (
          <li key={n.notification_id} className={`acc-note${n.is_read ? '' : ' acc-unread'}`}>
            <div>
              <p className="acc-note-text">{n.message}</p>
              <p className="acc-note-time">{formatDateTime(n.created_at)}</p>
            </div>
            <div className="acc-note-actions">
              {role && notificationLink(n.message, role) && (
                <Link className="acc-btn acc-btn-ghost" to={notificationLink(n.message, role)}
                  onClick={() => { if (!n.is_read) markRead(n.notification_id); }}>Open</Link>
              )}
              {!n.is_read && (
                <button className="acc-btn" disabled={busyId === n.notification_id}
                  onClick={() => markRead(n.notification_id)}>Mark as read</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
