import { Router, Response, Request } from "express";
import { getFirestore } from "firebase-admin/firestore";

const router = Router();

// ─── GET /market ──────────────────────────────────────────────────────────────
// Public route — no auth required
router.get("/", async (_req: Request, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const [indicatorsSnap, contentSnap] = await Promise.all([
            db.collection("marketInsights").doc("indicators").get(),
            db.collection("marketInsights").doc("content").get(),
        ]);

        const indicators = indicatorsSnap.exists
            ? (indicatorsSnap.data()?.items || [])
            : [];

        const content = contentSnap.exists ? contentSnap.data() : {};
        const news = content?.news || [];
        const insights = content?.insights || [];

        const updatedAt = indicatorsSnap.exists
            ? indicatorsSnap.data()?.updatedAt?.toDate()?.toISOString() || null
            : null;

        res.json({ success: true, data: { indicators, news, insights, updatedAt } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

export default router;