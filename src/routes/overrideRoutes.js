import { Router } from 'express';
import * as overrideController from '../controllers/overrideController.js';

const router = Router();

router.get('/', overrideController.getAllOverrides);
router.get('/:id', overrideController.getOverrideById);
router.post('/', overrideController.createOverride);
router.patch('/:id', overrideController.updateOverride);
router.delete('/:id', overrideController.deleteOverride);

export default router;
