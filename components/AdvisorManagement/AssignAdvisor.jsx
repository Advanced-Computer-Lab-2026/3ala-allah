import React, { useState } from 'react';
import axios from 'axios';

const AssignAdvisor = () => {
    const [form, setForm] = useState({ studentId: '', advisorId: '' });

    const handleAssign = async (e) => {
        e.preventDefault();
        try {
            await axios.post('/api/advisors/assign', form);
            alert('Advisor assigned successfully!');
        } catch (err) { alert('Error assigning advisor'); }
    };

    return (
        <div className="assign-advisor">
            <h3>Assign Advisor to Student</h3>
            <form onSubmit={handleAssign}>
                <input placeholder="Student ID" value={form.studentId} onChange={e => setForm({...form, studentId: e.target.value})} />
                <input placeholder="Advisor ID" value={form.advisorId} onChange={e => setForm({...form, advisorId: e.target.value})} />
                <button type="submit">Assign Now</button>
            </form>
        </div>
    );
};

export default AssignAdvisor;
