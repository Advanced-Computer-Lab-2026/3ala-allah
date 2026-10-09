// Standalone app for Person 8. On merge, Person 9 only needs the two app.use(...) lines marked below.
const express = require('express');
const cors = require('cors');
const errorHandler = require('./middleware/errorHandler');

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json());

app.use('/api/advisor/students', require('./routes/advisorStudents.routes')); // <-- Person 9: add to main routes index
app.use('/api/students', require('./routes/academicRecord.routes'));          // <-- Person 9: add to main routes index

app.use((req, res) => res.status(404).json({ message: 'Route not found.' }));
app.use(errorHandler);

module.exports = app;
