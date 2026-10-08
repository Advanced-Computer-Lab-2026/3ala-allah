import React, { useState, useEffect } from 'react';
import axios from 'axios';

const MyAdvisor = ({ studentId }) => {
    const [advisor, setAdvisor] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        const fetchAdvisor = async () => {
            try {
                const res = await axios.get(`/api/advisors/my-advisor/${studentId}`);
                setAdvisor(res.data);
            } catch (err) {
                setError(err.response?.data?.message || 'Error fetching advisor');
            }
        };
        if (studentId) fetchAdvisor();
    }, [studentId]);

    if (error) return <div className="advisor-error">{error}</div>;
    if (!advisor) return <div className="advisor-loading">Loading advisor info...</div>;

    return (
        <div className="my-advisor-card">
            <h3>My Assigned Advisor</h3>
            <p><strong>Name:</strong> {advisor.advisorName}</p>
            <p><strong>Email:</strong> {advisor.advisorEmail}</p>
        </div>
    );
};

export default MyAdvisor;
