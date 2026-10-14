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
export const titleCase = (s) => String(s ?? '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function Page({ title, subtitle, actions, children, wide = true }) {
  return (
    <div className={`mx-auto ${wide ? 'max-w-6xl' : 'max-w-3xl'} px-4 py-6 text-gray-800`}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export const Card = ({ title, actions, children, className = '' }) => (
  <section className={`mb-4 rounded-lg border border-gray-200 bg-white p-4 ${className}`}>
    {(title || actions) && (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {title && <h2 className="text-base font-semibold text-gray-900">{title}</h2>}
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

export const ErrorText = ({ children }) => (children ? <p role="alert" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{children}</p> : null);
export const OkText = ({ children }) => (children ? <p role="status" className="mb-3 rounded bg-green-50 px-3 py-2 text-sm text-green-800">{children}</p> : null);
export const Muted = ({ children }) => <p className="text-sm text-gray-500">{children}</p>;
export const Loading = () => <p className="text-sm text-gray-500">Loading…</p>;

const TONES = {
  gray: 'bg-gray-100 text-gray-700', blue: 'bg-blue-100 text-blue-800', green: 'bg-green-100 text-green-800',
  red: 'bg-red-100 text-red-800', amber: 'bg-amber-100 text-amber-800', purple: 'bg-purple-100 text-purple-800',
};
export const Badge = ({ tone = 'gray', children }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone] ?? TONES.gray}`}>{children}</span>
);

export const Button = ({ variant = 'primary', className = '', ...props }) => {
  const look = {
    primary: 'bg-gray-900 text-white hover:bg-black',
    blue: 'bg-blue-600 text-white hover:bg-blue-700',
    ghost: 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50',
  }[variant];
  return <button className={`rounded px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`} {...props} />;
};

export const inputClass = 'rounded border border-gray-300 bg-white px-2.5 py-1.5 text-sm';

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
          <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
            {columns.map((c) => <th key={c.key} className={`px-3 py-2 font-medium ${c.className ?? ''}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={columns.length} className="px-3 py-6 text-center text-gray-500">{empty}</td></tr>}
          {rows.map((r) => {
            const key = rowKey(r);
            return (
              <tr key={key}
                className={`border-b border-gray-100 ${onRowClick ? 'cursor-pointer hover:bg-gray-50' : ''} ${selectedKey === key ? 'bg-blue-50' : ''}`}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(r); } : undefined}>
                {columns.map((c) => <td key={c.key} className={`px-3 py-2 align-top ${c.className ?? ''}`}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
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
          className={`-mb-px border-b-2 px-3 py-2 text-sm ${active === t.id ? 'border-gray-900 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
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
