import { Router } from 'express';
import { syncPush, syncPull, syncPullProductions, syncPullReferenceData } from '../controllers/syncController';
import { authMiddleware } from '../middleware/auth';

const router = Router();

router.post('/push', authMiddleware, syncPush);
router.get('/pull', authMiddleware, syncPull);
router.get('/reference', authMiddleware, syncPullReferenceData);
router.get('/productions', authMiddleware, syncPullProductions);

export default router;
