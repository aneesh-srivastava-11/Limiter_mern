import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { loggerMiddleware } from './config/logger.js';
import quotaRoutes from './routes/quotaRoutes.js';

const app = express();

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(loggerMiddleware);

// Health check
app.get('/health', (req, res) => {
    res.status(200).json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Routes
app.use('/quota', quotaRoutes);

// 404 handler
app.use((req, res) => {
    res.status(404).json({ error: 'Not Found' });
});

// Global error handler
app.use((err, req, res, next) => {
    req.log.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
});

export default app;
