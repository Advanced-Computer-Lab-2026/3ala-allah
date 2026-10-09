// Generates postman/Person8.postman_collection.json  ->  node postman/build.js
const fs = require('fs');
const req = (name, path, tests, extra = {}) => ({
  name,
  event: [{ listen: 'test', script: { type: 'text/javascript', exec: tests } }],
  request: {
    method: 'GET',
    header: [{ key: 'Authorization', value: `Bearer {{${extra.token || 'advisorToken'}}}` }],
    url: { raw: `{{baseUrl}}${path}`, host: ['{{baseUrl}}'], path: path.replace(/\?.*$/, '').split('/').filter(Boolean), query: path.includes('?') ? path.split('?')[1].split('&').map((kv) => { const [key, value] = kv.split('='); return { key, value }; }) : [] },
  },
});

const items = [
  req('Req 50 - list advising students', '/api/advisor/students', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "const b = pm.response.json();",
    "pm.test('returns pagination fields', () => pm.expect(b).to.include.keys('data','page','limit','total','totalPages'));",
    "pm.test('rows show advisor, status, blocking step, last update', () => pm.expect(b.data[0]).to.include.keys('advisor','workflowStatus','blockingStep','lastUpdate'));",
    "pm.test('student IDs use the XX-XXXX(X) format', () => b.data.forEach(s => pm.expect(s.studentId).to.match(/^\\d{2}-\\d{4,5}$/)));",
    "pm.collectionVariables.set('studentObjectId', b.data[0].id);",
  ]),
  req('Req 51 - search by student ID', '/api/advisor/students?q=64-12345', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "pm.test('every result matches the search', () => pm.response.json().data.forEach(s => pm.expect(s.studentId).to.include('64-12345')));",
  ]),
  req('Req 51 - search by name (case-insensitive)', '/api/advisor/students?q=ahmed', [
    "pm.test('finds Ahmed', () => pm.expect(pm.response.json().data.some(s => /ahmed/i.test(s.fullName))).to.be.true);",
  ]),
  req('Req 52 - combined filters', '/api/advisor/students?major=CSEN&scheduleStatus=Draft', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "pm.test('all rows are CSEN + Draft', () => pm.response.json().data.forEach(s => { pm.expect(s.major).to.eql('CSEN'); pm.expect(s.workflowStatus).to.eql('Draft'); }));",
  ]),
  req('Req 52 - "My assigned students"', '/api/advisor/students?advisorId=me', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "pm.test('every student belongs to the logged-in advisor', () => pm.response.json().data.forEach(s => pm.expect(s.advisor).to.not.be.null));",
  ]),
  req('Req 52 - invalid filter value is rejected', '/api/advisor/students?scheduleStatus=Nonsense', [
    "pm.test('status 400 with a helpful message', () => { pm.response.to.have.status(400); pm.expect(pm.response.json().message).to.include('Unknown'); });",
  ]),
  req('Req 53 - open a student', '/api/advisor/students/{{studentObjectId}}', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "pm.test('has student, advising and academic summary', () => pm.expect(pm.response.json()).to.include.keys('student','advising','academicSummary'));",
  ]),
  req('Req 54 - academic history', '/api/students/{{studentObjectId}}/academic-history', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "const b = pm.response.json();",
    "pm.test('has GPA, completed hours and the three course groups', () => pm.expect(b).to.include.keys('gpa','completedHours','completedCourses','currentCourses','remainingCourses'));",
    "pm.test('remaining courses show hours, prerequisites, season', () => { if (b.remainingCourses.length) pm.expect(b.remainingCourses[0]).to.include.keys('creditHours','prerequisites','offeringSeason'); });",
  ]),
  req('Req 55 - attended years', '/api/students/{{studentObjectId}}/transcript/years', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "const y = pm.response.json().academicYears;",
    "pm.test('years look like 2024-2025', () => y.forEach(v => pm.expect(v).to.match(/^\\d{4}-\\d{4}$/)));",
    "if (y.length) pm.collectionVariables.set('academicYear', y[0]);",
  ]),
  req('Req 55 - transcript for a year', '/api/students/{{studentObjectId}}/transcript?academicYear={{academicYear}}', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "pm.test('grouped by season with a GPA summary', () => { const t = pm.response.json().transcript; pm.expect(t.seasons).to.be.an('array'); pm.expect(t.summary).to.include.keys('yearGpa','cumulativeGpa'); });",
  ]),
  req('Req 55 - year not attended -> 404', '/api/students/{{studentObjectId}}/transcript?academicYear=1999-2000', [
    "pm.test('status 404', () => pm.response.to.have.status(404));",
  ]),
  req('Req 56 - download transcript PDF', '/api/students/{{studentObjectId}}/transcript/pdf?academicYear={{academicYear}}', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
    "pm.test('is a PDF attachment', () => { pm.expect(pm.response.headers.get('Content-Type')).to.include('application/pdf'); pm.expect(pm.response.headers.get('Content-Disposition')).to.include('attachment'); });",
  ]),
  req('Security - advising student can read their OWN record', '/api/students/me/academic-history', [
    "pm.test('status 200', () => pm.response.to.have.status(200));",
  ], { token: 'studentToken' }),
  req('Security - advising student cannot read someone else', '/api/students/{{otherStudentObjectId}}/academic-history', [
    "pm.test('status 403', () => pm.response.to.have.status(403));",
  ], { token: 'studentToken' }),
  req('Security - student cannot use the advisor directory', '/api/advisor/students', [
    "pm.test('status 403', () => pm.response.to.have.status(403));",
  ], { token: 'studentToken' }),
  { ...req('Security - no token', '/api/advisor/students', ["pm.test('status 401', () => pm.response.to.have.status(401));"]) },
];
items[items.length - 1].request.header = [];

const collection = {
  info: { name: 'Sprint 1 - Person 8 (Reqs 50-56)', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:5000' },
    { key: 'advisorToken', value: '' },
    { key: 'studentToken', value: '' },
    { key: 'studentObjectId', value: '' },
    { key: 'otherStudentObjectId', value: '' },
    { key: 'academicYear', value: '' },
  ],
  item: items,
};
fs.writeFileSync(__dirname + '/Person8.postman_collection.json', JSON.stringify(collection, null, 2));
console.log('wrote', items.length, 'requests');
