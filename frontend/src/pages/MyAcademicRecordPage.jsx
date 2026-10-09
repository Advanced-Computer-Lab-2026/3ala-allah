import { useState } from 'react';
import AcademicHistoryView from '../components/record/AcademicHistoryView';
import TranscriptView from '../components/record/TranscriptView';

// Req 54/55/56 for an ADVISING STUDENT viewing their own record. The API enforces "own record only".
export default function MyAcademicRecordPage() {
  const [tab, setTab] = useState('history');
  return (
    <main className="page">
      <header className="page-head"><h1>My academic record</h1></header>
      <div role="tablist" aria-label="Academic record sections" className="tabs">
        <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'tab on' : 'tab'} onClick={() => setTab('history')}>Academic history</button>
        <button role="tab" aria-selected={tab === 'transcript'} className={tab === 'transcript' ? 'tab on' : 'tab'} onClick={() => setTab('transcript')}>Transcript</button>
      </div>
      <div role="tabpanel" className="panel">
        {tab === 'history' ? <AcademicHistoryView studentRef="me" /> : <TranscriptView studentRef="me" />}
      </div>
    </main>
  );
}
