// Req 57: an Advising Student submits or updates scheduling preferences before the advising
// deadline: preferred/avoided days, preferred/avoided time ranges, preferred groups, desired
// days off and an optional note, ranked by priority (top of the list = priority 1).
import React, { useEffect, useState } from 'react';
import api, { errorMessage, formatDate } from './api';
import { ErrorBox, Loading } from './ui';
import './advising.css';

const TYPES = [
  { value: 'PREFERRED_DAY', label: 'Preferred day' },
  { value: 'AVOIDED_DAY', label: 'Avoided day' },
  { value: 'DAY_OFF', label: 'Desired day off' },
  { value: 'PREFERRED_TIME', label: 'Preferred time range' },
  { value: 'AVOIDED_TIME', label: 'Avoided time range' },
  { value: 'PREFERRED_GROUP', label: 'Preferred group' },
];
const DAYS = ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'];
const dayLabel = (d) => d.charAt(0) + d.slice(1).toLowerCase();
const isTime = (t) => t === 'PREFERRED_TIME' || t === 'AVOIDED_TIME';
const newItem = () => ({ type: 'PREFERRED_DAY', day: 'SUNDAY', from: '08:15', to: '12:00', group: '' });

export default function MyPreferences() {
  const [items, setItems] = useState([]);
  const [note, setNote] = useState('');
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState([]);
  const [saved, setSaved] = useState('');

  const apply = (d) => {
    setItems(d.items.map((it) => ({ ...newItem(), ...it, day: it.day || (isTime(it.type) ? '' : 'SUNDAY') })));
    setNote(d.note || '');
    setMeta(d);
  };

  useEffect(() => {
    api.get('/preferences/me')
      .then((r) => apply(r.data))
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false));
  }, []);

  const locked = meta?.deadlinePassed;
  const update = (i, patch) => { setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x))); setSaved(''); };
  const move = (i, dir) => setItems((xs) => {
    const j = i + dir;
    if (j < 0 || j >= xs.length) return xs;
    const copy = [...xs];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });
  const remove = (i) => setItems((xs) => xs.filter((_, j) => j !== i));

  const save = async () => {
    setSaving(true);
    setErrors([]);
    setError('');
    setSaved('');
    try {
      const payload = items.map(({ type, day, from, to, group }) =>
        isTime(type) ? { type, from, to, ...(day ? { day } : {}) }
          : type === 'PREFERRED_GROUP' ? { type, group }
            : { type, day });
      const r = await api.put('/preferences/me', { items: payload, note });
      apply(r.data);
      setSaved(r.data.message);
    } catch (e) {
      setErrors(e?.response?.data?.errors || []);
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loading text="Loading your preferences…" />;
  if (!meta) return <ErrorBox message={error} />;

  return (
    <div className="adv-section">
      <div className="adv-card">
        <h3>My scheduling preferences</h3>
        <p className="adv-muted adv-small">
          Put your most important preference at the top. Preferences are not guaranteed: they never override
          mandatory courses, prerequisites, published offerings, capacity, timetable clashes or credit-hour limits.
        </p>
        <p className="adv-small">
          {meta.advisingDeadline ? <>Advising deadline: <strong>{formatDate(meta.advisingDeadline)}</strong></> : 'No advising deadline has been set yet.'}
          {meta.submitted && <> · Last saved {formatDate(meta.updatedAt)}</>}
        </p>
        {locked && <div className="adv-error">The advising deadline has passed, so your preferences can no longer be changed.</div>}

        {items.length === 0 && <p className="adv-muted">You have no preferences yet. Add one below, or leave it empty.</p>}
        <ol className="adv-pref-list">
          {items.map((it, i) => (
            <li key={i} className="adv-pref-row">
              <span className="adv-rank">{i + 1}</span>
              <select className="adv-input" value={it.type} disabled={locked} aria-label="Preference type"
                onChange={(e) => update(i, { type: e.target.value, day: isTime(e.target.value) ? '' : it.day || 'SUNDAY' })}>
                {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              {(!isTime(it.type) && it.type !== 'PREFERRED_GROUP') && (
                <select className="adv-input" value={it.day} disabled={locked} onChange={(e) => update(i, { day: e.target.value })} aria-label="Day">
                  {DAYS.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
                </select>
              )}
              {isTime(it.type) && (
                <>
                  <select className="adv-input" value={it.day} disabled={locked} onChange={(e) => update(i, { day: e.target.value })} aria-label="Day (optional)">
                    <option value="">Any day</option>
                    {DAYS.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
                  </select>
                  <input className="adv-input" type="time" value={it.from} disabled={locked} onChange={(e) => update(i, { from: e.target.value })} aria-label="From" />
                  <span className="adv-muted">to</span>
                  <input className="adv-input" type="time" value={it.to} disabled={locked} onChange={(e) => update(i, { to: e.target.value })} aria-label="To" />
                </>
              )}
              {it.type === 'PREFERRED_GROUP' && (
                <input className="adv-input" placeholder="Group, e.g. T12" value={it.group} disabled={locked} maxLength={20}
                  onChange={(e) => update(i, { group: e.target.value })} aria-label="Group" />
              )}
              <span className="adv-row-actions">
                <button className="adv-btn adv-btn-small adv-btn-ghost" disabled={locked || i === 0} onClick={() => move(i, -1)} aria-label="Move up">▲</button>
                <button className="adv-btn adv-btn-small adv-btn-ghost" disabled={locked || i === items.length - 1} onClick={() => move(i, 1)} aria-label="Move down">▼</button>
                <button className="adv-btn adv-btn-small adv-btn-danger" disabled={locked} onClick={() => remove(i)}>Remove</button>
              </span>
            </li>
          ))}
        </ol>
        <button className="adv-btn adv-btn-ghost" disabled={locked || items.length >= 20} onClick={() => setItems((xs) => [...xs, newItem()])}>
          + Add preference
        </button>

        <label className="adv-label adv-block">
          Note (optional)
          <textarea className="adv-input" rows={3} maxLength={500} value={note} disabled={locked}
            onChange={(e) => { setNote(e.target.value); setSaved(''); }} placeholder="Anything your advisor should know" />
          <span className="adv-muted adv-small">{note.length}/500</span>
        </label>

        {error && meta && (
          <div className="adv-error" role="alert">
            <span>{error}</span>
            {errors.length > 0 && <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          </div>
        )}
        {saved && <div className="adv-success" role="status">{saved}</div>}
        <button className="adv-btn" onClick={save} disabled={locked || saving}>
          {saving ? 'Saving…' : meta.submitted ? 'Update preferences' : 'Submit preferences'}
        </button>
      </div>
    </div>
  );
}
