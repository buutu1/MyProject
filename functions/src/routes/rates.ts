import { Router, Response, Request } from "express";
import { getFirestore } from "firebase-admin/firestore";

const router = Router();

const DEFAULT_RATES = {
    money_market_note: 10,
    dollar_note: 12,
    fixed_income_tiers: [
        { label: "₦250k – ₦999k", minAmt: 250000, maxAmt: 999999, d30: 6.00, d60: 6.25, d90: 6.50, d180: 6.60, d365: 6.75 },
        { label: "₦1M – ₦4.99M", minAmt: 1000000, maxAmt: 4999999, d30: 7.00, d60: 7.25, d90: 7.50, d180: 7.60, d365: 7.75 },
        { label: "₦5M – ₦9.99M", minAmt: 5000000, maxAmt: 9999999, d30: 8.00, d60: 8.25, d90: 8.50, d180: 8.60, d365: 8.75 },
        { label: "₦10M – ₦19.99M", minAmt: 10000000, maxAmt: 19999999, d30: 9.00, d60: 9.25, d90: 9.50, d180: 9.60, d365: 9.75 },
        { label: "₦20M – ₦49.99M", minAmt: 20000000, maxAmt: 49999999, d30: 10.00, d60: 10.25, d90: 10.50, d180: 10.75, d365: 11.00 },
        { label: "₦50M – ₦99.99M", minAmt: 50000000, maxAmt: 99999999, d30: 11.00, d60: 11.50, d90: 12.00, d180: 12.50, d365: 13.00 },
        { label: "₦100M & above", minAmt: 100000000, maxAmt: Infinity, d30: 13.00, d60: 13.25, d90: 13.50, d180: 14.00, d365: 14.50 },
    ],
};

// ─── GET /rates ───────────────────────────────────────────────────────────────
// Public route — no auth required
router.get("/", async (_req: Request, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("rateGuide").doc("current").get();
        const rates = snap.exists ? { ...DEFAULT_RATES, ...snap.data() } : DEFAULT_RATES;
        res.json({ success: true, data: rates });
    } catch (err: any) {
        res.json({ success: true, data: DEFAULT_RATES });
    }
});

export default router;