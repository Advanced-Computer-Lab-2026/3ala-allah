import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { listAdvisingStudents, getFilterOptions } from '../api/students';
import { errorMessage } from '../api/client';
import SearchBar from '../components/directory/SearchBar';
import FilterPanel from '../components/directory/FilterPanel';
import DirectoryTable from '../components/directory/DirectoryTable';
import Pagination from '../components/directory/Pagination';
import StatusBadge from '../components/StatusBadge';
import useDebounce from '../hooks/useDebounce';
import { REASON, REQUEST_TYPE, formatDateTime } from '../utils/format';

const LIMIT = 15;
const FILTER_KEYS = ['advisorId', 'major', 'advisingReason', 'scheduleStatus', 'pendingRequestType'];

// Req 50 (list) + 51 (search) + 52 (filter) + 53 (open a student). Everything lives in the URL, so
// opening a student and coming back keeps the same search, filters and page.
export default function AdvisingStudentsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();

  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || ''])), [params]);
  const page = Math.max(parseInt(params.get('page'), 10) || 1, 1);
  const urlQuery = params.get('q') || '';

  const [searchText, setSearchText] = useState(urlQuery);
  const debounced = useDebounce(searchText);
  const [options, setOptions] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const update = (changes, resetPage = true) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => { if (debounced !== urlQuery) update({ q: debounced.trim() }); /* eslint-disable-next-line */ }, [debounced]);

  useEffect(() => {
    getFilterOptions().then(setOptions).catch((e) => setError(errorMessage(e)));
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true); setError('');
    listAdvisingStudents({ q: urlQuery, ...filters, page, limit: LIMIT })
      .then((d) => alive && setResult(d))
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [urlQuery, filters, page]);

  const fields = options
    ? [
        { key: 'advisorId', label: 'Advisor', allLabel: 'All advisors', options: [{ value: 'unassigned', label: 'Not assigned' }, ...options.advisors.map((a) => ({ value: a.id, label: a.isMe ? `${a.fullName} (me)` : a.fullName }))] },
        { key: 'major', label: 'Major', options: options.majors.map((m) => ({ value: m, label: m })) },
        { key: 'advisingReason', label: 'Advising reason', options: options.advisingReasons.map((r) => ({ value: r, label: REASON[r] })) },
        { key: 'scheduleStatus', label: 'Schedule status', options: options.scheduleStatuses.map((s) => ({ value: s, label: s })) },
        { key: 'pendingRequestType', label: 'Pending request', options: options.pendingRequestTypes.map((t) => ({ value: t, label: REQUEST_TYPE[t] })) },
      ]
    : [];

  const clearAll = () => { setSearchText(''); setParams(new URLSearchParams(), { replace: true }); };
  const showMine = () => update({ advisorId: filters.advisorId === 'me' ? '' : 'me' });
  const open = (row) => navigate(`/advisor/students/${row.id}`, { state: { from: location.search } });
  const hasAnyCriteria = urlQuery || FILTER_KEYS.some((k) => filters[k]);

  const columns = [
    { key: 'studentId', header: 'Student ID', render: (r) => <Link to={`/advisor/students/${r.id}`} state={{ from: location.search }} onClick={(e) => e.stopPropagation()} className="id-link">{r.studentId}</Link> },
    { key: 'name', header: 'Student', render: (r) => <><span className="primary">{r.fullName}</span><small>{r.email}</small></> },
    { key: 'major', header: 'Major / semester', render: (r) => `${r.major} - ${r.currentSemester ?? '-'}` },
    { key: 'advisor', header: 'Assigned advisor', render: (r) => r.advisor?.fullName || <span className="muted">Not assigned</span> },
    { key: 'status', header: 'Workflow status', render: (r) => <StatusBadge status={r.workflowStatus} /> },
    { key: 'blocking', header: 'Blocking step', render: (r) => r.blockingStep || <span className="muted">Nothing blocking</span> },
    { key: 'updated', header: 'Last update', render: (r) => formatDateTime(r.lastUpdate) },
  ];

  return (
    <main className="page">
      <header className="page-head">
        <h1>Advising students</h1>
        <p>All advising students, including those assigned to other advisors.</p>
      </header>

      <section className="panel" aria-label="Search and filters">
        <SearchBar value={searchText} onChange={setSearchText} label="Search by student ID, name or GUC email" placeholder="64-12345, Ahmed, or name@student.guc.edu.eg" />
        <FilterPanel fields={fields} values={filters} onChange={(k, v) => update({ [k]: v })} onClear={clearAll}>
          <button type="button" className={`btn ${filters.advisorId === 'me' ? 'btn-on' : ''}`} onClick={showMine} aria-pressed={filters.advisorId === 'me'}>My assigned students</button>
        </FilterPanel>
      </section>

      <p className="result-count" aria-live="polite">
        {loading ? 'Loading students...' : result ? `${result.total} student${result.total === 1 ? '' : 's'} found` : ''}
      </p>

      {error && <p role="alert" className="notice notice-error">{error}</p>}

      {result && result.data.length > 0 && (
        <>
          <DirectoryTable columns={columns} rows={result.data} onOpen={open} caption="Advising students" />
          <Pagination page={result.page} totalPages={result.totalPages} total={result.total} limit={result.limit} onPage={(p) => update({ page: String(p) }, false)} />
        </>
      )}

      {result && result.data.length === 0 && !loading && (
        <div className="empty">
          <h2>{hasAnyCriteria ? 'No students match these criteria' : 'No advising students yet'}</h2>
          {hasAnyCriteria && <p>Check the spelling of the student ID, name or email, or remove a filter.</p>}
          {hasAnyCriteria && <button type="button" className="btn btn-primary" onClick={clearAll}>Clear search and filters</button>}
        </div>
      )}
    </main>
  );
}
