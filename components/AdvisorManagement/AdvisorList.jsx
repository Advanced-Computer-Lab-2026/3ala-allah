import React, { useState, useEffect } from 'react';
import axios from 'axios';

const AdvisorList = () => {
    const [advisors, setAdvisors] = useState([]);
    const [newAdvisor, setNewAdvisor] = useState({ guc_email: '', full_name: '', password: '' });

    const fetchAdvisors = async () => {
        try {
            const res = await axios.get('/api/advisors');
            setAdvisors(res.data);
        } catch (err) { console.error('Error fetching advisors', err); }
    };

    const handleAdd = async (e) => {
        e.preventDefault();
        try {
            await axios.post('/api/advisors/add', newAdvisor);
            alert('Advisor added successfully');
            setNewAdvisor({ guc_email: '', full_name: '', password: '' });
            fetchAdvisors();
        } catch (err) { alert('Error adding advisor'); }
    };

    const handleRemove = async (id) => {
        if (window.confirm('Are you sure you want to remove this advisor?')) {
            try {
                await axios.delete(`/api/advisors/remove/${id}`);
                alert('Advisor removed');
                fetchAdvisors();
            } catch (err) { alert('Error removing advisor'); }
        }
    };

    useEffect(() => { fetchAdvisors(); }, []);

    return (
        <div className="advisor-management">
            <h2>Advisor Management</h2>
            <form onSubmit={handleAdd}>
                <input placeholder="Email" value={newAdvisor.guc_email} onChange={e => setNewAdvisor({...newAdvisor, guc_email: e.target.value})} />
                <input placeholder="Full Name" value={newAdvisor.full_name} onChange={e => setNewAdvisor({...newAdvisor, full_name: e.target.value})} />
                <input type="password" placeholder="Password" value={newAdvisor.password} onChange={e => setNewAdvisor({...newAdvisor, password: e.target.value})} />
                <button type="submit">Add Advisor</button>
            </form>
            <ul>
                {advisors.map(a => (
                    <li key={a._id}>{a.full_name} ({a.guc_email}) <button onClick={() => handleRemove(a._id)}>Remove</button></li>
                ))}
            </ul>
        </div>
    );
};

export default AdvisorList;
