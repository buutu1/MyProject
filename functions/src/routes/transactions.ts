import { Router, Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { AuthenticatedRequest } from "../types";
import { authenticate } from "../middleware/auth";

const router = Router();

// ─── GET /transactions ────────────────────────────────────────────────────────
router.get("/", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;

        const snap = await db.collection("transactions")
            .where("userId", "==", uid)
            .orderBy("createdAt", "desc")
            .get();

        const transactions = snap.docs.map((d) => {
            const t = d.data();
            return {
                id: d.id,
                type: t.type,
                amount: t.amount,
                currency: t.currency,
                direction: t.direction,
                status: t.status,
                description: t.description || "",
                reference: t.reference || "",
                productType: t.productType || null,
                investmentId: t.investmentId || null,
                penalty: t.penalty || null,
                withholdingTax: t.withholdingTax || null,
                createdAt: t.createdAt?.toDate()?.toISOString() || null,
                processedAt: t.processedAt?.toDate()?.toISOString() || null,
            };
        });

        res.json({ success: true, data: { transactions } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

export default router;