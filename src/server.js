import dotenv from 'dotenv';
dotenv.config();

import app from './app.js';
import { logger } from './config/logger.js';

const PORT = process.env.PORT || 3000;

// Export app for serverless environments (like Vercel)
export default app;

// Only start the server if not explicitly disabled or if run locally
// Vercel handles starting up the server automatically.
if (process.env.NODE_ENV !== 'production' || process.env.VERCEL !== '1') {
    const server = app.listen(PORT, () => {
        logger.info(`Server is running on port ${PORT}`);
    });

    // Graceful shutdown
    process.on('SIGTERM', () => {
        logger.info('SIGTERM signal received: closing HTTP server');
        server.close(() => {
            logger.info('HTTP server closed');
        });
    });
}
