const request = require('supertest');
const app = require('../src/app');

// These need no database: authentication rejects the request before any query runs.
describe('route protection', () => {
  const routes = [
    '/api/advisor/students',
    '/api/advisor/students/filter-options',
    '/api/advisor/students/64-12345',
    '/api/students/me/academic-history',
    '/api/students/me/transcript/years',
    '/api/students/me/transcript?academicYear=2024-2025',
    '/api/students/me/transcript/pdf?academicYear=2024-2025',
  ];
  test.each(routes)('GET %s without a token is 401', async (url) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(401);
  });

  test('a garbage token is 401', async () => {
    const res = await request(app).get('/api/advisor/students').set('Authorization', 'Bearer nope');
    expect(res.status).toBe(401);
  });

  test('unknown route is 404', async () => {
    expect((await request(app).get('/api/nope')).status).toBe(404);
  });
});
