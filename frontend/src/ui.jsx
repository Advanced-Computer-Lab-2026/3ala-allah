// Small shared building blocks for the app's own pages (Tailwind).
import { useCallback, useEffect, useState } from 'react';
import api, { errorMessage } from './api/api';

/** GET a URL and keep { data, error, loading, reload }. Pass null to skip the request. */
export function useApi(url, params) {
  const key = url ? `${url}?${JSON.stringify(params ?? {})}` : null;
  const [state, setState] = useState({ data: null, error: '', loading: Boolean(url) });
  const load = useCallback(async () => {
    if (!url) { setState({ data: null, error: '', loading: false }); return; }
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const { data } = await api.get(url, { params });
      setState({ data, error: '', loading: false });
    } catch (err) {
      setState({ data: null, error: errorMessage(err), loading: false });
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
/** Money as shown everywhere in the app: "EGP 1,050.00". */
export const fmtMoney = (egp) => `EGP ${Number(egp ?? 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const titleCase = (s) => String(s ?? '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function Page({ title, subtitle, actions, children, wide = true }) {
  return (
    <div className={`mx-auto ${wide ? 'max-w-6xl' : 'max-w-3xl'} px-4 py-8 text-gray-800 sm:px-6`}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight text-gray-900">{title}</h1>
          {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-gray-600">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export const Card = ({ title, actions, children, className = '' }) => (
  <section className={`mb-4 rounded-lg border border-gray-200 bg-white p-5 shadow-elev-1 ${className}`}>
    {(title || actions) && (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {title && <h2 className="text-[17px] font-semibold text-gray-900">{title}</h2>}
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

/** Styleguide alerts: soft fill, matching border, a status dot. tone = success | info | warning | error */
export function Alert({ tone = 'info', children }) {
  if (!children) return null;
  const look = {
    success: 'border-success-border bg-success-bg text-success-text',
    info: 'border-info-border bg-info-bg text-info-text',
    warning: 'border-warning-border bg-warning-bg text-warning-text',
    error: 'border-error-border bg-error-bg text-error-text',
  }[tone];
  const dot = { success: 'bg-success-icon', info: 'bg-info-icon', warning: 'bg-warning-icon', error: 'bg-error-icon' }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`mb-3 flex items-start gap-2.5 rounded border px-3 py-2 text-sm ${look}`}>
      <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
export const ErrorText = ({ children }) => <Alert tone="error">{children}</Alert>;
export const OkText = ({ children }) => <Alert tone="success">{children}</Alert>;
export const Muted = ({ children }) => <p className="text-sm text-gray-500">{children}</p>;
export const Loading = () => <p className="text-sm text-gray-500">Loading…</p>;

// Styleguide chips: pill-shaped with a soft fill. `primary` is the solid teal "active filter" chip.
const TONES = {
  gray: 'bg-gray-100 text-gray-700', blue: 'bg-primary-50 text-primary-700', green: 'bg-success-bg text-success-text',
  red: 'bg-error-bg text-error-text', amber: 'bg-warning-bg text-warning-text', purple: 'bg-purple-50 text-purple-800',
  primary: 'bg-primary-600 text-white',
};
export const Badge = ({ tone = 'gray', children }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone] ?? TONES.gray}`}>{children}</span>
);

// Styleguide buttons. primary = teal (hover lighter, pressed darker), secondary = outlined, tertiary = text only.
// `blue` and `ghost` are the older names for primary and secondary; existing pages keep working.
const BUTTON = {
  primary: 'bg-primary-600 text-white hover:bg-primary-500 active:bg-primary-700',
  secondary: 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-100 active:bg-gray-200',
  tertiary: 'text-gray-700 hover:bg-gray-100 active:bg-gray-200',
  danger: 'bg-error-icon text-white hover:opacity-90',
};
BUTTON.blue = BUTTON.primary;
BUTTON.ghost = BUTTON.secondary;
const BUTTON_BASE = 'inline-flex items-center justify-center gap-1.5 rounded px-3.5 py-2 text-sm font-medium transition-colors';

export const Button = ({ variant = 'primary', className = '', ...props }) => (
  <button className={`${BUTTON_BASE} disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON[variant] ?? BUTTON.primary} ${className}`} {...props} />
);
/** The same look for <a href> links such as downloads and exports: className={linkButton('secondary')} */
export const linkButton = (variant = 'primary') => `${BUTTON_BASE} ${BUTTON[variant] ?? BUTTON.primary}`;

export const inputClass = 'rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 hover:border-gray-400';

/** label/value rows */
export const Details = ({ rows }) => (
  <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[180px_1fr]">
    {rows.filter(Boolean).map(([label, value]) => (
      <div key={label} className="contents">
        <dt className="text-gray-500">{label}</dt>
        <dd className="text-gray-900">{value ?? '—'}</dd>
      </div>
    ))}
  </dl>
);

/** A simple table: columns = [{ key, label, render?, className? }] */
export function Table({ columns, rows, rowKey, onRowClick, selectedKey, empty = 'Nothing to show.' }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-600">
            {columns.map((c) => <th key={c.key} className={`px-3 py-2.5 font-medium ${c.className ?? ''}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={columns.length} className="px-3 py-6 text-center text-gray-500">{empty}</td></tr>}
          {rows.map((r) => {
            const key = rowKey(r);
            return (
              <tr key={key}
                className={`border-b border-gray-100 last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-gray-50' : ''} ${selectedKey === key ? 'bg-primary-50' : ''}`}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(r); } : undefined}>
                {columns.map((c) => <td key={c.key} className={`px-3 py-2.5 align-top ${c.className ?? ''}`}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, totalPages, total, onPage }) {
  if (!total) return null;
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-gray-600">
      <span>{total} result{total === 1 ? '' : 's'}</span>
      <div className="flex items-center gap-2">
        <Button variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span>Page {page} of {totalPages}</span>
        <Button variant="ghost" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="mb-4 flex flex-wrap gap-1 border-b border-gray-200">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={`-mb-px border-b-2 px-3 py-2 text-sm ${active === t.id ? 'border-primary-600 font-medium text-primary-700' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

const STATUS_TONE = {
  'Not Started': 'gray', Draft: 'amber', 'Ready for Student Review': 'blue', 'Change Request Pending': 'amber',
  'Pending Approval': 'purple', 'Awaiting Payment Choice': 'amber', 'Deferred to Next Installment': 'gray',
  'Ready to Process': 'blue', Processed: 'green', Reopened: 'red', 'Schedule Assigned': 'green',
  'Swap Request Open': 'blue', 'Swap Completed': 'green', 'Swap Withdrawn': 'gray', 'Swap Expired': 'red',
};
export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status] ?? 'gray'}>{status ?? '—'}</Badge>;
