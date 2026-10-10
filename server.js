import dotenv from 'dotenv';
dotenv.config();
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import morgan from 'morgan';
import advisorRoutes from './routes/advisorRoutes.js';
import academicRoutes from './routes/academicRoutes.js';

const app = express();

// Middleware
app.use(morgan('dev'));
app.use(cors());
app.use(express.json());

// Database Connection
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/guc_project';
mongoose.connect(MONGO_URI)
    .then(() => console.log('✅ MongoDB connected successfully'))
    .catch(err => console.error('❌ MongoDB connection error:', err));

// Routes
app.use('/api/advisors', advisorRoutes);
app.use('/api/academic', academicRoutes);

// Health check for Person 9/TAs
app.get('/api/health', (req, res) => res.json({ status: 'Person 4 Module Active' }));

// Global Error Handler (Fixes "next is not a function" and raw error leaks)
app.use((err, req, res, next) => {
    console.error(err.stack);
    const status = err.status || 500;
    res.status(status).json({
        error: {
            message: err.message || 'Internal Server Error',
            status: status
        }
    });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
    console.log(`
🚀 PERSON 4 MODULE STARTED
--------------------------------------------------
Port: ${PORT}
Env: ${process.env.NODE_ENV || 'development'}
DB: ${MONGO_URI.split('@')[0]}...
--------------------------------------------------
    `);
});
