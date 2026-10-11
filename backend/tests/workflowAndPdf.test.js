const fs = require('fs');
const os = require('os');
const path = require('path');
const { blockingStepFor, BLOCKING_STEPS } = require('../src/services/workflow');
const { ADVISING_STATUSES } = require('../src/config/academic');
const { renderTranscriptPdf } = require('../src/services/transcriptPdf');
const { buildTranscript } = require('../src/services/transcript');
const { catalogue, records } = require('./fixtures');

test('every advising status has a blocking-step entry; Processed has none', () => {
  ADVISING_STATUSES.forEach((s) => expect(Object.keys(BLOCKING_STEPS)).toContain(s));
  expect(blockingStepFor('Processed')).toBeNull();
  expect(blockingStepFor('Draft')).toMatch(/Advisor/);
});

test('Req 56 - transcript PDF is a valid PDF', async () => {
  const transcript = buildTranscript({ records, catalogue, academicYear: '2024-2025' });
  const student = { studentId: '64-12345', fullName: 'Ahmed Mostafa', major: 'CSEN', currentSemester: 5 };
  const file = path.join(os.tmpdir(), 'transcript-test.pdf');
  const doc = renderTranscriptPdf({ student, transcript });
  await new Promise((resolve) => {
    const out = fs.createWriteStream(file);
    doc.pipe(out);
    out.on('finish', resolve);
    doc.end();
  });
  const bytes = fs.readFileSync(file);
  expect(bytes.slice(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(1500);
});
