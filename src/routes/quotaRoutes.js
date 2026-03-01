import { Router } from 'express';
import * as quotaController from '../controllers/quotaController.js';

const router = Router();

router.post('/check', quotaController.checkQuota);
router.post('/increment', quotaController.incrementQuota);
router.get('/usage', quotaController.getUsage);

export default router;
