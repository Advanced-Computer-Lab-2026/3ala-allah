import React, { useState, useEffect } from 'react';
import axios from 'axios';

const HistoryView = ({ studentId }) => {
    const [history, setHistory] = useState([]);

    useEffect(() => {
        const fetchHistory = async () => {
            try {
                const res = await axios.get(`/api/academic/history/${studentId}`);
                setHistory(res.data);
            } catch (err) { console.error(err); }
        };
        fetchHistory();
    }, [studentId]);

    return (
        <div className="academic-history">
            <h3>Academic History</h3>
            <table>
                <thead>
                    <tr>
                        <th>Course Code</th>
                        <th>Grade</th>
                        <th>Year</th>
                        <th>Semester</th>
                        <th>Status</th>
                    </tr>
                </thead>
                <tbody>
                    {history.map((rec, i) => (
                        <tr key={i}>
                            <td>{rec.course_code}</td>
                            <td>{rec.grade}</td>
                            <td>{rec.academic_year}</td>
                            <td>{rec.semester_taken}</td>
                            <td>{rec.status}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

export default HistoryView;
