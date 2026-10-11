import React, { useState } from 'react';
import axios from 'axios';

const TranscriptGenerator = ({ studentId }) => {
    const [year, setYear] = useState('');
    const [transcript, setTranscript] = useState(null);

    const fetchTranscript = async () => {
        try {
            const res = await axios.get(`/api/academic/transcript?studentId=${studentId}&year=${year}`);
            setTranscript(res.data);
        } catch (err) { alert('Error generating transcript'); }
    };

    return (
        <div className="transcript-generator">
            <h3>Generate Transcript</h3>
            <input placeholder="Academic Year (e.g. 2025/26)" value={year} onChange={e => setYear(e.target.value)} />
            <button onClick={fetchTranscript}>Generate</button>
            {transcript && (
                <div className="transcript-result">
                    <p>Total Courses: {transcript.totalCourses}</p>
                    <p>Completed: {transcript.completedCourses}</p>
                    <ul>
                        {transcript.courses.map((c, i) => <li key={i}>{c.course_code}: {c.grade}</li>)}
                    </ul>
                </div>
            )}
        </div>
    );
};

export default TranscriptGenerator;
