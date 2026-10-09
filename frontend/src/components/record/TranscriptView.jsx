import { useEffect, useState } from 'react';
import { getTranscriptYears, getTranscript, downloadTranscriptPdf } from '../../api/students';
import { errorMessage } from '../../api/client';
import { SEASON, SITTING } from '../../utils/format';

const resultText = (r) => (r.status === 'UNATTENDED' ? 'Unattended' : r.passed ? 'Passed' : 'Failed');

// Req 55 (pick a year, see the transcript) + Req 56 (download that transcript as PDF).
export default function TranscriptView({ studentRef }) {
  const [years, setYears] = useState(null);
  const [year, setYear] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setYears(null); setYear(''); setData(null); setError('');
    getTranscriptYears(studentRef)
      .then((y) => { if (!alive) return; setYears(y); if (y.length) setYear(y[y.length - 1]); })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [studentRef]);

  useEffect(() => {
    if (!year) return undefined;
    let alive = true;
    setData(null); setError('');
    getTranscript(studentRef, year).then((d) => alive && setData(d)).catch((e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [studentRef, year]);

  const download = async () => {
    setBusy(true); setError('');
    try { await downloadTranscriptPdf(studentRef, year, data.student.studentId); }
    catch (e) { setError('The PDF could not be downloaded. ' + (e.response?.status ? 'Try again in a moment.' : errorMessage(e))); }
    finally { setBusy(false); }
  };

  if (years && years.length === 0) return <p className="muted">This student has no published results yet, so there is no transcript to show.</p>;

  return (
    <div>
      <div className="transcript-bar">
        <div className="field">
          <label htmlFor="academic-year">Academic year</label>
          <select id="academic-year" value={year} onChange={(e) => setYear(e.target.value)} disabled={!years}>
            {(years || []).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-primary" onClick={download} disabled={!data || busy}>
          {busy ? 'Preparing PDF...' : 'Download PDF'}
        </button>
      </div>

      {error && <p role="alert" className="notice notice-error">{error}</p>}
      {!data && !error && <p className="muted" aria-live="polite">Loading transcript...</p>}

      {data && (
        <article className="transcript" aria-label={`Transcript ${data.transcript.academicYear}`}>
          <header>
            <h3>{data.student.fullName}</h3>
            <p>{data.student.studentId} - {data.student.major} - Academic year {data.transcript.academicYear}</p>
          </header>
          {data.transcript.seasons.map((s) => (
            <section key={s.season}>
              <h4>{SEASON[s.season]} semester</h4>
              <table className="table compact">
                <thead>
                  <tr><th scope="col">Code</th><th scope="col">Course</th><th scope="col">Hours</th><th scope="col">Sitting</th><th scope="col">Grade</th><th scope="col">Result</th></tr>
                </thead>
                <tbody>
                  {s.results.map((r) => (
                    <tr key={`${r.courseCode}-${r.sitting}`} className={r.sitting !== 'REGULAR' ? 'makeup' : ''}>
                      <td>{r.courseCode}</td><td>{r.courseName}</td><td>{r.creditHours ?? '-'}</td>
                      <td>{SITTING[r.sitting]}</td><td><strong>{r.grade || '-'}</strong></td>
                      <td className={r.passed ? 'ok' : 'flag'}>{resultText(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <footer>
            <span>Year GPA <strong>{data.transcript.summary.yearGpa ?? '-'}</strong></span>
            <span>Cumulative GPA <strong>{data.transcript.summary.cumulativeGpa ?? '-'}</strong></span>
            <span>Completed hours <strong>{data.transcript.summary.cumulativeCompletedHours}</strong></span>
          </footer>
        </article>
      )}
    </div>
  );
}
