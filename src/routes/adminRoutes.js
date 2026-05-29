import { Router } from 'express';
import * as adminController from '../controllers/adminController.js';

const router = Router();

// Tenant specific admin APIs
router.get('/tenants/:id/usage', adminController.getTenantUsage);
router.get('/tenants/:id/limits', adminController.getTenantLimits);
router.get('/tenants/:id/events', adminController.getTenantEvents);

// Global analytics and history
router.get('/usage/history', adminController.getGlobalHistory);
router.get('/usage/analytics', adminController.getGlobalAnalytics);

export default router;
