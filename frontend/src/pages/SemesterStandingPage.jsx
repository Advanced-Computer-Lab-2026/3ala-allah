import { useState } from 'react';
import api, { errorMessage } from '../api/api';
import { Button, Card, ErrorText, OkText, Page, inputClass } from '../ui';

export default function SemesterStandingPage() {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const query = String(form.get('student_id')).trim();
      const { data: directory } = await api.get('/students', { params: { search: query } });
      const student = directory.students.find(row => row.studentId === query);
      if (!student) throw new Error('No student matches that GUC student ID.');
      const { data } = await api.put(`/semester-standings/${encodeURIComponent(student.id)}/${form.get('semester')}`,
        { standing: form.get('standing') });
      setMessage(data.warning_sent ? 'Standing saved and probation warning sent.' : 'Standing saved.');
    } catch (err) { setError(err.response ? errorMessage(err) : err.message); }
    finally { setBusy(false); }
  }
  return (
    <Page title="Semester standing" wide={false}>
      <Card>
        <ErrorText>{error}</ErrorText>
        <OkText>{message}</OkText>
        <form className="flex flex-col items-start gap-3" onSubmit={save}>
          <label>GUC student ID <input className={`${inputClass} block`} name="student_id" required /></label>
          <label>Semester number <input className={`${inputClass} block`} name="semester" type="number" min="1" required /></label>
          <label>Final academic standing
            <select className={`${inputClass} block`} name="standing" required defaultValue="">
              <option value="">Choose standing</option>
              <option value="GOOD_STANDING">Good academic standing</option>
              <option value="PROBATION">Probation</option>
            </select>
          </label>
          <Button disabled={busy}>Save standing</Button>
        </form>
      </Card>
    </Page>
  );
}
