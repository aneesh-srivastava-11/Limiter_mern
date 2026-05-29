import { Router } from 'express';
import * as planController from '../controllers/planController.js';

const router = Router();

router.get('/', planController.getAllPlans);
router.get('/:id', planController.getPlanById);
router.post('/', planController.createPlan);
router.patch('/:id', planController.updatePlan);
router.delete('/:id', planController.deletePlan);

export default router;
