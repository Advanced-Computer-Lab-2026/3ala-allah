import React, { useState, useEffect } from 'react';
import axios from 'axios';

const StudentPreferences = ({ studentId }) => {
    const [prefs, setPrefs] = useState([]);
    const [newPref, setNewPref] = useState({ preference_type: 'PREFERRED_DAY', value: '', priority: 1 });

    const fetchPrefs = async () => {
        try {
            const res = await axios.get(`/api/academic/preferences/${studentId}`);
            setPrefs(res.data);
        } catch (err) { console.error(err); }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        try {
            await axios.post(`/api/academic/preferences/${studentId}`, newPref);
            alert('Preference saved');
            fetchPrefs();
        } catch (err) { alert('Error saving preference'); }
    };

    useEffect(() => { fetchPrefs(); }, [studentId]);

    return (
        <div className="student-preferences">
            <h3>Student Scheduling Preferences</h3>
            <form onSubmit={handleSave}>
                <select value={newPref.preference_type} onChange={e => setNewPref({...newPref, preference_type: e.target.value})}>
                    <option value="PREFERRED_DAY">Preferred Day</option>
                    <option value="AVOIDED_TIME">Avoided Time</option>
                    <option value="PREFERRED_GROUP">Preferred Group</option>
                </select>
                <input placeholder="Value" value={newPref.value} onChange={e => setNewPref({...newPref, value: e.target.value})} />
                <input type="number" placeholder="Priority" value={newPref.priority} onChange={e => setNewPref({...newPref, priority: e.target.value})} />
                <button type="submit">Save Preference</button>
            </form>
            <ul>
                {prefs.map((p, i) => (
                    <li key={i}>{p.preference_type}: {p.value} (Priority: {p.priority})</li>
                ))}
            </ul>
        </div>
    );
};

export default StudentPreferences;
