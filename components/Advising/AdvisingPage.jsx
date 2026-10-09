// Advisor entry point: list (Req 50-52) -> select -> details (Req 53).
// Mount it on the Advisor's "Advising students" route, e.g. <Route path="/advising" element={<AdvisingPage />} />
import React, { useState } from 'react';
import AdvisingStudents from './AdvisingStudents';
import StudentAdvisingDetails from './StudentAdvisingDetails';

export default function AdvisingPage() {
  const [selected, setSelected] = useState(null);
  return selected
    ? <StudentAdvisingDetails studentId={selected} onBack={() => setSelected(null)} />
    : <AdvisingStudents onSelect={setSelected} />;
}
