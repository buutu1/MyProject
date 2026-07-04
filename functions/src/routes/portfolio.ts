import { Router, Response } from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { Storage } from "@google-cloud/storage";
import { AuthenticatedRequest } from "../types";
import { authenticate } from "../middleware/auth";
import {
    calculateInterest, isMatureNow, pCur, pLabel,
    calcProgress, genRef, calculateWHT, calculatePenalty
} from "../services/calculations";

const router = Router();

// ─── GET /portfolio ───────────────────────────────────────────────────────────
router.get("/", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;

        // Fetch investments, user profile, and exchange rate in parallel
        const [invSnap, userSnap, marketSnap, reqSnap] = await Promise.all([
            db.collection("investments").where("userId", "==", uid).get(),
            db.collection("users").doc(uid).get(),
            db.collection("marketInsights").doc("indicators").get(),
            db.collection("requests")
                .where("userId", "==", uid)
                .where("status", "==", "approved")
                .get(),
        ]);

        const actedOnMap = new Map<string, string>();
        reqSnap.docs.forEach(d => {
            const r = d.data();
            if (r.investmentId && ["withdrawal", "liquidation", "rollover"].includes(r.type)) {
                actedOnMap.set(r.investmentId, r.type);
            }
        });

        // Exchange rate
        let usdToNgn = 1580;
        if (marketSnap.exists) {
            const items: any[] = marketSnap.data()?.items || [];
            const rateItem = items.find((i: any) => {
                const label = (i.name || i.title || "").toLowerCase().replace(/[\s\/\-_]/g, "");
                return label.includes("ngnusd") || label.includes("usdngn");
            });
            if (rateItem) {
                const parsed = parseFloat((rateItem.value || "").toString().replace(/[^0-9.]/g, ""));
                if (!isNaN(parsed) && parsed > 0) usdToNgn = parsed;
            }
        }

        const userData = userSnap.data() || {};

        // Build investment list
        // Build investment list
        // Build investment list
        const investments = invSnap.docs.map((d) => {
            const inv = d.data() as any;
            const principal = Number(inv.principal || 0);
            const rate = Number(inv.interestRate || 0);
            const interest = calculateInterest(principal, rate, inv.startDate, inv.maturityDate);
            const isMatured = isMatureNow(inv.maturityDate);

            const actionTaken = actedOnMap.get(d.id);
            let displayStatus: string;

            if (actionTaken === "rollover" || inv.status === "rolled_over") {
                displayStatus = "rolled_over";
            } else if (actionTaken === "withdrawal" || inv.status === "withdrawn") {
                displayStatus = "withdrawn";
            } else if (actionTaken === "liquidation" || inv.status === "liquidated") {
                displayStatus = "liquidated";
            } else if (isMatured && inv.status === "active") {
                displayStatus = "matured";
            } else {
                displayStatus = inv.status;
            }
            return {
                id: d.id,
                productType: inv.productType,
                productLabel: pLabel(inv.productType),
                currency: pCur(inv.productType),
                principal,
                interestRate: rate,
                currentValue: parseFloat((principal + interest).toFixed(2)),
                interestEarned: interest,
                startDate: inv.startDate?.toDate()?.toISOString() || null,
                maturityDate: inv.maturityDate?.toDate()?.toISOString() || null,
                status: displayStatus,
                progress: calcProgress(inv.startDate, inv.maturityDate),
                liquidatedAt: inv.liquidatedAt?.toDate()?.toISOString() || null,
            };
        });

        // Metrics
        const activeInvs = investments.filter(i => i.status === "active");
        const allNonDeleted = investments; // Include all for earnings totals

        let totalEarningsNGN = 0, totalEarningsUSD = 0;
        let weightedRateSum = 0, totalPrincipal = 0;
        let daySum = 0, dayCount = 0;
        const activeCount = activeInvs.length;

        // Earnings from ALL investments ever held
        allNonDeleted.forEach((inv) => {
            if (inv.currency === "USD") totalEarningsUSD += inv.interestEarned;
            else totalEarningsNGN += inv.interestEarned;
        });

        // Rate and duration metrics from active investments only
        activeInvs.forEach((inv) => {
            weightedRateSum += inv.interestRate * inv.principal;
            totalPrincipal += inv.principal;

            if (inv.startDate && inv.maturityDate) {
                const days = Math.round((new Date(inv.maturityDate).getTime() - new Date(inv.startDate).getTime()) / 86400000);
                if (days > 0) { daySum += days; dayCount++; }
            }
        });

        const avgRate = totalPrincipal > 0 ? parseFloat((weightedRateSum / totalPrincipal).toFixed(1)) : 0;
        const avgDuration = dayCount > 0 ? Math.round(daySum / dayCount) : 0;
        const earningsDisplay = totalEarningsNGN > 0
            ? `₦${totalEarningsNGN.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : `$${totalEarningsUSD.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        res.json({
            success: true,
            data: {
                investments,
                metrics: { avgRate, totalEarningsDisplay: earningsDisplay, avgDuration, activeCount },
                settlementBank: userData.settlementBank || null,
                usdToNgn,
            },
        });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /portfolio/payment-accounts ─────────────────────────────────────────
router.get("/payment-accounts", authenticate, async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("settings").doc("paymentAccounts").get();
        res.json({ success: true, data: snap.exists ? snap.data() : null });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /portfolio/upload-url ───────────────────────────────────────────────
router.post("/upload-url", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const uid = req.user!.uid;
        const { fileName, fileType } = req.body;
        if (!fileName || !fileType) {
            res.status(400).json({ success: false, error: "fileName and fileType are required" });
            return;
        }

        const storage = new Storage();
        const bucket = storage.bucket("stiam-portfolio-dashboard.appspot.com");
        const filePath = `receipts/${uid}/${Date.now()}_${fileName}`;
        const file = bucket.file(filePath);

        const [signedUrl] = await file.getSignedUrl({
            action: "write",
            expires: Date.now() + 10 * 60 * 1000,
            contentType: fileType,
            version: "v4", // 👈 only new addition here
        });

        const fileUrl = `https://storage.googleapis.com/${bucket.name}/${filePath}`;
        res.json({ success: true, data: { signedUrl, fileUrl } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /portfolio/requests/new-investment ──────────────────────────────────
router.post("/requests/new-investment", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;
        const { productType, amount, preferredStartDate, tenure, notes, receiptFileName, receiptFileType, receiptURL } = req.body;

        if (!productType || !amount || !preferredStartDate || !tenure || !receiptURL) {
            res.status(400).json({ success: false, error: "Missing required fields" });
            return;
        }

        await db.collection("requests").add({
            userId: uid,
            type: "new_investment",
            status: "pending",
            details: {
                productType, amount: Number(amount),
                preferredStartDate, tenure: Number(tenure),
                notes: notes || null,
                receiptFileName: receiptFileName || null,
                receiptFileType: receiptFileType || null,
                receiptURL,
            },
            createdAt: FieldValue.serverTimestamp(),
        });

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /portfolio/requests/rollover ───────────────────────────────────────
router.post("/requests/rollover", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;
        const body = req.body;

        if (!body.investmentId || !body.rolloverType || !body.tenor) {
            res.status(400).json({ success: false, error: "Missing required fields" });
            return;
        }

        // Verify investment belongs to this user
        const invSnap = await db.collection("investments").doc(body.investmentId).get();
        if (!invSnap.exists || invSnap.data()?.userId !== uid) {
            res.status(403).json({ success: false, error: "Investment not found" });
            return;
        }

        await db.collection("requests").add({
            userId: uid,
            investmentId: body.investmentId,
            type: "rollover",
            status: "pending",
            details: {
                rolloverType: body.rolloverType,
                rolloverAmount: body.rolloverAmount,
                payoutAmount: body.payoutAmount,
                withholdingTax: body.withholdingTax,
                grossInterestPayout: body.grossInterestPayout || 0,
                productType: body.productType,
                currency: body.currency,
                tenor: Number(body.tenor),
                preferredStartDate: body.preferredStartDate,
                bankAccount: body.bankAccount || null,
                bankName: body.bankName || null,
                accountName: body.accountName || null,
                originalPrincipal: body.originalPrincipal,
                interestEarned: body.interestEarned,
                maturedValue: body.maturedValue,
            },
            createdAt: FieldValue.serverTimestamp(),
        });

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /portfolio/requests/liquidate ──────────────────────────────────────
router.post("/requests/liquidate", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;
        const body = req.body;

        if (!body.investmentId || !body.bankAccount || !body.bankName) {
            res.status(400).json({ success: false, error: "Missing required fields" });
            return;
        }

        // Verify investment belongs to this user
        const invSnap = await db.collection("investments").doc(body.investmentId).get();
        if (!invSnap.exists || invSnap.data()?.userId !== uid) {
            res.status(403).json({ success: false, error: "Investment not found" });
            return;
        }

        await db.collection("requests").add({
            userId: uid,
            investmentId: body.investmentId,
            type: body.type || "liquidation",
            status: "pending",
            details: {
                productType: body.productType,
                currency: body.currency,
                principal: body.principal,
                interestEarned: body.interestEarned,
                withholdingTax: body.withholdingTax,
                penalty: body.penalty,
                netPayout: body.netPayout,
                isEarlyExit: body.isEarlyExit,
                bankAccount: body.bankAccount,
                bankName: body.bankName,
                accountName: body.accountName || null,
                reason: body.reason || null,
            },
            createdAt: FieldValue.serverTimestamp(),
        });

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

export default router;