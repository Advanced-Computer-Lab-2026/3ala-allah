// Advising Student entry point: own academic history (54), transcript + PDF (55-56) and
// scheduling preferences (57). Mount on the student's route, e.g. <Route path="/my-academics" element={<MyAcademicPage />} />
import React, { useState } from 'react';
import AcademicHistory from './AcademicHistory';
import Transcript from './Transcript';
import MyPreferences from './MyPreferences';
import { Tabs } from './ui';
import './advising.css';

const TABS = [
  { key: 'history', label: 'Academic history' },
  { key: 'transcript', label: 'Transcript' },
  { key: 'preferences', label: 'Scheduling preferences' },
];

export default function MyAcademicPage() {
  const [tab, setTab] = useState('history');
  return (
    <div className="adv-page">
      <div className="adv-header"><h2>My Academics</h2></div>
      <Tabs tabs={TABS} active={tab} onChange={setTab} />
      {tab === 'history' && <AcademicHistory studentId="me" />}
      {tab === 'transcript' && <Transcript studentId="me" />}
      {tab === 'preferences' && <MyPreferences />}
    </div>
  );
}
