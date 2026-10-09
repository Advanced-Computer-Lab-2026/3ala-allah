import client from './client';

const clean = (params) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));

export const listAdvisingStudents = (params) => client.get('/advisor/students', { params: clean(params) }).then((r) => r.data);
export const getFilterOptions = () => client.get('/advisor/students/filter-options').then((r) => r.data);
export const getStudentDetails = (id) => client.get(`/advisor/students/${id}`).then((r) => r.data);
export const getAcademicHistory = (ref) => client.get(`/students/${ref}/academic-history`).then((r) => r.data);
export const getTranscriptYears = (ref) => client.get(`/students/${ref}/transcript/years`).then((r) => r.data.academicYears);
export const getTranscript = (ref, academicYear) => client.get(`/students/${ref}/transcript`, { params: { academicYear } }).then((r) => r.data);

export async function downloadTranscriptPdf(ref, academicYear, studentId) {
  const res = await client.get(`/students/${ref}/transcript/pdf`, { params: { academicYear }, responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = `transcript-${studentId}-${academicYear}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
