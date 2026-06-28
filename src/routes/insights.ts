import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { calcHealthScore, getCashFlowProjection, getSpendingInsights } from '../services/finance';

const router = Router();
router.use(authenticate);

router.get('/health-score', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const score = await calcHealthScore(req.user!.sub);
    res.json(score);
  } catch (err) { next(err); }
});

router.get('/cash-flow', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projection = await getCashFlowProjection(req.user!.sub);
    res.json(projection);
  } catch (err) { next(err); }
});

router.get('/spending', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const insights = await getSpendingInsights(req.user!.sub);
    res.json(insights);
  } catch (err) { next(err); }
});

export default router;
