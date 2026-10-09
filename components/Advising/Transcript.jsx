// Req 55: select an attended academic year and view its transcript
//         (Winter, Spring, Summer, first-makeup and second-makeup results)
// Req 56: download the displayed transcript as a PDF
import React, { useEffect, useState } from 'react';
import api, { errorMessage, formatGpa } from './api';
import useApi from './useApi';
import { Badge, Empty, ErrorBox, Loading } from './ui';
import './advising.css';

export default function Transcript({ studentId = 'me' }) {
  const years = useApi(`/academic/${studentId}/transcript/years`);
  const [year, setYear] = useState('');
  const transcript = useApi(year ? `/academic/${studentId}/transcript?year=${encodeURIComponent(year)}` : null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    if (years.data?.years?.length && !year) setYear(years.data.years[0]);
  }, [years.data, year]);

  const download = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const r = await api.get(`/academic/${studentId}/transcript/pdf`, { params: { year }, responseType: 'blob' });
      const name = (r.headers['content-disposition'] || '').match(/filename="(.+)"/)?.[1] || `transcript_${year.replace('/', '-')}.pdf`;
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setDownloadError(errorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  if (years.loading) return <Loading text="Loading attended years…" />;
  if (years.error) return <ErrorBox message={years.error} onRetry={years.reload} />;
  if (!years.data?.years.length) return <Empty text="No attended academic years yet." />;
  const t = transcript.data;

  return (
    <div className="adv-section">
      <div className="adv-card adv-toolbar adv-row">
        <label className="adv-label">
          Academic year
          <select className="adv-input" value={year} onChange={(e) => setYear(e.target.value)}>
            {years.data.years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <button className="adv-btn" onClick={download} disabled={!t || downloading}>
          {downloading ? 'Preparing PDF…' : 'Download PDF'}
        </button>
      </div>
      {downloadError && <ErrorBox message={downloadError} />}
      {transcript.loading && <Loading text="Loading transcript…" />}
      {transcript.error && <ErrorBox message={transcript.error} onRetry={transcript.reload} />}

      {t && (
        <>
          {t.sections.map((s) => (
            <div className="adv-card" key={s.key}>
              <h3>{s.title} <span className="adv-muted adv-small">Term GPA {formatGpa(s.termGpa)} · {s.hoursEarned}/{s.hoursAttempted} hours earned</span></h3>
              <div className="adv-table-wrap"><table className="adv-table">
                <thead><tr><th>Code</th><th>Course</th><th>Hours</th><th>Grade</th><th>Points</th><th>Result</th></tr></thead>
                <tbody>{s.rows.map((r) => (
                  <tr key={`${r.code}-${r.season}`}>
                    <td className="adv-mono">{r.code}</td>
                    <td>{r.name}{s.key.endsWith('MAKEUP') && <span className="adv-muted"> ({r.seasonLabel})</span>}</td>
                    <td>{r.creditHours}</td><td className="adv-strong">{r.grade ?? '—'}</td>
                    <td>{formatGpa(r.gradePoints)}</td><td><Badge value={r.status} /></td>
                  </tr>))}
                </tbody>
              </table></div>
            </div>
          ))}
          <div className="adv-card adv-totals">
            <span>Year GPA <strong>{formatGpa(t.yearGpa)}</strong></span>
            <span>Cumulative GPA <strong>{formatGpa(t.cumulativeGpa)}</strong></span>
            <span>Hours earned this year <strong>{t.hoursEarnedThisYear}</strong></span>
            <span>Cumulative hours earned <strong>{t.cumulativeHoursEarned}</strong></span>
          </div>
        </>
      )}
    </div>
  );
}
