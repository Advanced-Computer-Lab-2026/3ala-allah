// Req 50: list of ALL advising students (assigned Advisor, workflow status, blocking step, last update)
// Req 51: search by student ID, full name or GUC email
// Req 52: filter by Advisor (incl. "My assigned students"), major, advising reason,
//         schedule status and pending-request type — combinable and clearable
// Req 53: click a row to open the student's advising details (onSelect)
import React, { useCallback, useEffect, useState } from 'react';
import api, { errorMessage, formatDate, formatShortDate, formatGpa } from './api';
import { Badge, Empty, ErrorBox, Loading } from './ui';
import './advising.css';

const EMPTY_FILTERS = { advisor: '', major: '', reason: '', status: '', pendingType: '' };
const PENDING_LABEL = { SLOT_CHANGE: 'Slot change', EXTRA_HOURS: 'Extra hours', MANDATORY_REMOVAL: 'Mandatory removal', EXIT_EXAM: 'Exit exam' };

export default function AdvisingStudents({ onSelect }) {
  const [options, setOptions] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [sort, setSort] = useState('-updated');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get('/advising/students/filter-options').then((r) => setOptions(r.data)).catch((e) => setError(errorMessage(e)));
  }, []);

  // Search after the user stops typing for 300 ms.
  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { search, sort, page, limit: 15 };
      Object.entries(filters).forEach(([k, v]) => { if (v) params[k] = v; });
      const r = await api.get('/advising/students', { params });
      setData(r.data);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [search, filters, sort, page]);

  useEffect(() => { load(); }, [load]);

  const setFilter = (key, value) => { setFilters((f) => ({ ...f, [key]: value })); setPage(1); };
  const activeCount = Object.values(filters).filter(Boolean).length + (search ? 1 : 0);
  const clearAll = () => { setFilters(EMPTY_FILTERS); setSearchInput(''); setSearch(''); setPage(1); };
  const sortBy = (key) => setSort((s) => (s === key ? `-${key}` : key));
  const arrow = (key) => (sort === key ? ' ▲' : sort === `-${key}` ? ' ▼' : '');

  return (
    <div className="adv-page">
      <div className="adv-header">
        <div>
          <h2>Advising Students</h2>
          <p className="adv-muted">All advising students, including those assigned to other advisors. Select a student to open their advising details.</p>
        </div>
      </div>

      <div className="adv-card adv-toolbar">
        <input className="adv-input adv-search" placeholder="Search by student ID (e.g. 64-12345), name or GUC email"
          value={searchInput} onChange={(e) => setSearchInput(e.target.value)} aria-label="Search advising students" />
        <div className="adv-filters">
          <select className="adv-input" value={filters.advisor} onChange={(e) => setFilter('advisor', e.target.value)} aria-label="Advisor">
            <option value="">All advisors</option>
            {options?.advisors.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
          <select className="adv-input" value={filters.major} onChange={(e) => setFilter('major', e.target.value)} aria-label="Major">
            <option value="">All majors</option>
            {options?.majors.map((m) => <option key={m} value={m}>{m === 'UNDECLARED' ? 'Undeclared' : m}</option>)}
          </select>
          <select className="adv-input" value={filters.reason} onChange={(e) => setFilter('reason', e.target.value)} aria-label="Advising reason">
            <option value="">All advising reasons</option>
            {options?.reasons.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <select className="adv-input" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} aria-label="Schedule status">
            <option value="">All schedule statuses</option>
            {options?.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="adv-input" value={filters.pendingType} onChange={(e) => setFilter('pendingType', e.target.value)} aria-label="Pending request type">
            <option value="">Any pending request</option>
            {options?.pendingTypes.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <button className="adv-btn adv-btn-ghost" onClick={clearAll} disabled={!activeCount}>
            Clear filters{activeCount ? ` (${activeCount})` : ''}
          </button>
        </div>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!data && loading && <Loading text="Loading advising students…" />}

      {data && (
        <div className="adv-card">
          <div className="adv-table-meta">
            {data.total} student{data.total === 1 ? '' : 's'}{loading ? ' · updating…' : ''}
          </div>
          {data.students.length === 0 ? (
            <Empty text="No advising students match your search or filters." />
          ) : (
            <div className="adv-table-wrap">
              <table className="adv-table adv-table-clickable">
                <thead>
                  <tr>
                    <th onClick={() => sortBy('studentId')} className="adv-sortable">Student ID{arrow('studentId')}</th>
                    <th onClick={() => sortBy('name')} className="adv-sortable">Name{arrow('name')}</th>
                    <th onClick={() => sortBy('semester')} className="adv-sortable">Major · Sem{arrow('semester')}</th>
                    <th>GPA</th>
                    <th>Assigned advisor</th>
                    <th>Advising reason</th>
                    <th>Status / waiting on</th>
                    <th onClick={() => sortBy('updated')} className="adv-sortable">Last update{arrow('updated')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((s) => (
                    <tr key={s.id} tabIndex={0} onClick={() => onSelect?.(s.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter') onSelect?.(s.id); }}>
                      <td className="adv-mono">{s.studentId}</td>
                      <td><div className="adv-strong">{s.fullName}</div><div className="adv-muted adv-small">{s.email}</div></td>
                      <td className="adv-nowrap">{s.major} · {s.currentSemester ?? '—'}</td>
                      <td>{formatGpa(s.gpa)}</td>
                      <td>{s.assignedAdvisor ? s.assignedAdvisor.fullName : <span className="adv-muted">Not assigned</span>}</td>
                      <td>{s.advisingReasonLabels.length ? s.advisingReasonLabels.join(', ') : <span className="adv-muted">—</span>}</td>
                      <td>
                        <Badge value={s.workflowStatus} />
                        {s.pendingRequests.map((p) => <Badge key={p} value={PENDING_LABEL[p] || p} tone="amber" />)}
                        <div className="adv-muted adv-small">{s.blockingStep}</div>
                      </td>
                      <td className="adv-small adv-nowrap" title={formatDate(s.lastUpdated)}>{formatShortDate(s.lastUpdated)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.totalPages > 1 && (
            <div className="adv-pager">
              <button className="adv-btn adv-btn-small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span>Page {data.page} of {data.totalPages}</span>
              <button className="adv-btn adv-btn-small" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
