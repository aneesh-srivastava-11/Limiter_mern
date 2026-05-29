import { Router } from 'express';
import * as webhookController from '../controllers/webhookController.js';

const router = Router();

router.get('/', webhookController.getAllSubscriptions);
router.post('/', webhookController.createSubscription);
router.delete('/:id', webhookController.deleteSubscription);

export default router;
