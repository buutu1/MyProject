import { Router, Response } from "express";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { AuthenticatedRequest } from "../types";
import { authenticate, requireAdmin, requirePermission } from "../middleware/auth";
import {
    pRate, pCur, pLabel, genRef, calculateWHT, calculatePenalty,
    parseDate, calcMaturityPayout, daysUntilMaturity
} from "../services/calculations";
import { sendNotification } from "../services/notifications";
import { logAudit } from "../services/audit";


const router = Router();
const SUPER_ADMIN_UID = "2OnH6c266Cdlo0fxU6XY08UwRU83";

// ─── GET /admin/overview ──────────────────────────────────────────────────────
router.get("/overview", authenticate, requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const [clientsSnap, invSnap, reqSnap] = await Promise.all([
            db.collection("users").where("role", "==", "client").get(),
            db.collection("investments").where("status", "==", "active").get(),
            db.collection("requests").where("status", "==", "pending").get(),
        ]);

        const clients = clientsSnap.docs.filter(d => d.data().role !== "deleted");
        const activeInvs = invSnap.docs.map(d => d.data());
        const ngnAUM = activeInvs.filter(i => pCur(i.productType) === "NGN")
            .reduce((s, i) => s + Number(i.principal || 0), 0);

        res.json({
            success: true, data: {
                totalClients: clients.length,
                activeInvestments: activeInvs.length,
                ngnAUM,
                pendingRequests: reqSnap.size,
            }
        });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/clients ───────────────────────────────────────────────────────
router.get("/clients", authenticate, requireAdmin, requirePermission("viewClients"), async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("users").where("role", "==", "client").get();
        const clients = snap.docs
            .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate()?.toISOString() || null }))
            .filter((c: any) => c.role !== "deleted");
        res.json({ success: true, data: { clients } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── DELETE /admin/clients/:uid ───────────────────────────────────────────────
router.delete("/clients/:uid", authenticate, requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        await db.collection("users").doc(String(req.params.uid)).update({
            isActive: false,
            deletedAt: FieldValue.serverTimestamp(),
            deletedBy: req.user!.uid,
            role: "deleted",
        });
        await logAudit(req.user!.uid, "DELETE_CLIENT", String(req.params.uid), "user", {});
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/investments ───────────────────────────────────────────────────
router.get("/investments", authenticate, requireAdmin, async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("investments").get();
        const investments = snap.docs.map(d => ({
            id: d.id, ...d.data(),
            startDate: d.data().startDate?.toDate()?.toISOString() || null,
            maturityDate: d.data().maturityDate?.toDate()?.toISOString() || null,
            createdAt: d.data().createdAt?.toDate()?.toISOString() || null,
            liquidatedAt: d.data().liquidatedAt?.toDate()?.toISOString() || null,
        }));
        res.json({ success: true, data: { investments } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/requests ──────────────────────────────────────────────────────
router.get("/requests", authenticate, requireAdmin, requirePermission("manageRequests"), async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("requests").orderBy("createdAt", "desc").get();
        const requests = snap.docs.map(d => ({
            id: d.id, ...d.data(),
            createdAt: d.data().createdAt?.toDate()?.toISOString() || null,
            processedAt: d.data().processedAt?.toDate()?.toISOString() || null,
        }));
        res.json({ success: true, data: { requests } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/requests/:id/approve ───────────────────────────────────────
router.patch("/requests/:id/approve", authenticate, requireAdmin, requirePermission("manageRequests"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { adminNote } = req.body;
        const ratesSnap = await db.collection("rateGuide").doc("current").get();
        const rateGuide = ratesSnap.exists ? ratesSnap.data() as any : null;

        let requestData: any;

        // ── Idempotency guard — atomic read + status check + update ──
        try {
            await db.runTransaction(async (t) => {
                const reqSnap = await t.get(db.collection("requests").doc(String(req.params.id)));
                if (!reqSnap.exists) throw new Error("NOT_FOUND");

                const data = reqSnap.data() as any;
                if (data.status !== "pending") throw new Error("ALREADY_PROCESSED");

                requestData = { id: reqSnap.id, ...data };

                t.update(db.collection("requests").doc(String(req.params.id)), {
                    status: "approved", adminNote: adminNote || null,
                    processedAt: FieldValue.serverTimestamp(), processedBy: req.user!.uid,
                });
            });
        } catch (err: any) {
            if (err.message === "NOT_FOUND") {
                res.status(404).json({ success: false, error: "Request not found" }); return;
            }
            if (err.message === "ALREADY_PROCESSED") {
                res.status(409).json({ success: false, error: "Request has already been processed" }); return;
            }
            throw err;
        }

        await logAudit(req.user!.uid, "APPROVE_REQUEST", String(req.params.id), "request", {
            requestType: requestData.type, userId: requestData.userId, adminNote: adminNote || null
        });

        // Process based on type
        if (["topup", "top_up", "top_up_payment_confirmed"].includes(requestData.type)) {
            await processTopUp(db, requestData, req.user!.uid, rateGuide);
            const amt = requestData.details?.amount ? `${pCur(requestData.details.productType) === "USD" ? "$" : "₦"}${Number(requestData.details.amount).toLocaleString()}` : "";
            await sendNotification(requestData.userId, "💰 Top-up Credited",
                `Your top-up of ${amt} into your ${pLabel(requestData.details?.productType)} has been approved and credited.`);
        } else if (["liquidation", "withdrawal"].includes(requestData.type)) {
            await processLiquidation(db, requestData, req.user!.uid);
            const d = requestData.details || {};
            await sendNotification(requestData.userId, "💸 Payout Successful",
                `Your ${requestData.type === "liquidation" ? "early liquidation" : "maturity withdrawal"} has been processed. Net payout: ${pCur(d.productType) === "USD" ? "$" : "₦"}${Number(d.netPayout || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}.`);
        } else if (requestData.type === "rollover") {
            await processRollover(db, requestData, req.user!.uid, rateGuide);
            const d = requestData.details || {};
            const newRate = rateGuide ? pRate(d.productType, d.rolloverAmount, d.tenor, rateGuide) : 0;
            await sendNotification(requestData.userId, "🔄 Rollover Successful",
                `Your investment has been rolled over. New principal: ${pCur(d.productType) === "USD" ? "$" : "₦"}${Number(d.rolloverAmount || 0).toLocaleString()} at ${newRate}% p.a. for ${d.tenor} days.`);
        } else if (requestData.type === "new_investment") {
            await processNewInvestment(db, requestData, req.user!.uid, rateGuide);
            const d = requestData.details || {};
            const rate = rateGuide ? pRate(d.productType, d.amount, d.tenure, rateGuide) : 0;
            await sendNotification(requestData.userId, "✅ Investment Approved",
                `Your ${pLabel(d.productType)} investment of ${pCur(d.productType) === "USD" ? "$" : "₦"}${Number(d.amount || 0).toLocaleString()} at ${rate}% p.a. for ${d.tenure} days has been approved and is now active.`);
        }

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/requests/:id/reject ────────────────────────────────────────
router.patch("/requests/:id/reject", authenticate, requireAdmin, requirePermission("manageRequests"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { adminNote } = req.body;

        let requestData: any;

        try {
            await db.runTransaction(async (t) => {
                const reqSnap = await t.get(db.collection("requests").doc(String(req.params.id)));
                if (!reqSnap.exists) throw new Error("NOT_FOUND");

                const data = reqSnap.data() as any;
                if (data.status !== "pending") throw new Error("ALREADY_PROCESSED");

                requestData = { id: reqSnap.id, ...data };

                t.update(db.collection("requests").doc(String(req.params.id)), {
                    status: "rejected", adminNote: adminNote || null,
                    processedAt: FieldValue.serverTimestamp(), processedBy: req.user!.uid,
                });
            });
        } catch (err: any) {
            if (err.message === "NOT_FOUND") {
                res.status(404).json({ success: false, error: "Request not found" }); return;
            }
            if (err.message === "ALREADY_PROCESSED") {
                res.status(409).json({ success: false, error: "Request has already been processed" }); return;
            }
            throw err;
        }

        await logAudit(req.user!.uid, "REJECT_REQUEST", String(req.params.id), "request", {
            requestType: requestData.type || null,
            userId: requestData.userId || null,
            adminNote: adminNote || null
        });

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /admin/investments ──────────────────────────────────────────────────
router.post("/investments", authenticate, requireAdmin, requirePermission("addInvestments"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { userId, productType, principal, interestRate, startDate, maturityDate, reference } = req.body;
        if (!userId || !productType || !principal || !interestRate || !startDate || !maturityDate) {
            res.status(400).json({ success: false, error: "Missing required fields" }); return;
        }
        const currency = pCur(productType);
        const start = Timestamp.fromDate(new Date(startDate));
        const maturity = Timestamp.fromDate(new Date(maturityDate));

        const invRef = await db.collection("investments").add({
            userId, productType, currency, principal: Number(principal),
            interestRate: Number(interestRate), startDate: start, maturityDate: maturity,
            status: "active", createdAt: FieldValue.serverTimestamp(), createdBy: req.user!.uid,
        });
        await db.collection("transactions").add({
            userId, investmentId: invRef.id, productType, type: "initial_deposit",
            amount: Number(principal), currency, status: "completed", direction: "in",
            description: "Initial investment deposit", reference: reference || genRef(),
            createdAt: FieldValue.serverTimestamp(), processedAt: FieldValue.serverTimestamp(),
        });
        await sendNotification(userId, "📈 New Investment Created",
            `A new ${pLabel(productType)} investment of ${currency === "USD" ? "$" : "₦"}${Number(principal).toLocaleString()} at ${interestRate}% p.a. has been set up for you. Maturity date: ${maturityDate}.`,
            "investment");
        await logAudit(req.user!.uid, "CREATE_INVESTMENT", invRef.id, "investment", {
            userId, productType, principal, interestRate
        });
        res.json({ success: true, data: { investmentId: invRef.id } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /admin/notifications ────────────────────────────────────────────────
router.post("/notifications", authenticate, requireAdmin, requirePermission("sendNotifications"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { recipient, type, title, message } = req.body;
        if (!title || !message) { res.status(400).json({ success: false, error: "title and message required" }); return; }

        if (recipient === "broadcast") {
            const snap = await db.collection("users").where("role", "==", "client").get();
            const batch = db.batch();
            snap.docs.filter(d => d.data().role !== "deleted").forEach(d => {
                const ref = db.collection("notifications").doc();
                batch.set(ref, { userId: d.id, title, message, type: type || "info", isRead: false, createdAt: FieldValue.serverTimestamp(), sentBy: req.user!.uid });
            });
            await batch.commit();
        } else {
            await sendNotification(recipient, title, message, type || "info", req.user!.uid);
        }
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/notifications ─────────────────────────────────────────────────
router.get("/notifications", authenticate, requireAdmin, async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("notifications").orderBy("createdAt", "desc").limit(20).get();
        const notifications = snap.docs.map(d => ({
            id: d.id, ...d.data(),
            createdAt: d.data().createdAt?.toDate()?.toISOString() || null,
        }));
        res.json({ success: true, data: { notifications } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/admins ────────────────────────────────────────────────────────
router.get("/admins", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (req.user!.uid !== SUPER_ADMIN_UID) { res.status(403).json({ success: false, error: "Super admin only" }); return; }
    try {
        const db = getFirestore();
        const snap = await db.collection("users").where("role", "==", "admin").get();
        const admins = snap.docs.map(d => ({
            id: d.id, ...d.data(),
            createdAt: d.data().createdAt?.toDate()?.toISOString() || null,
        }));
        res.json({ success: true, data: { admins } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /admin/admins ───────────────────────────────────────────────────────
router.post("/admins", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (req.user!.uid !== SUPER_ADMIN_UID) { res.status(403).json({ success: false, error: "Super admin only" }); return; }
    try {
        const db = getFirestore();
        const { email, password, firstName, lastName, permissions } = req.body;
        if (!email || !password || !firstName || !lastName) {
            res.status(400).json({ success: false, error: "Missing required fields" }); return;
        }
        const userRecord = await getAuth().createUser({ email, password, displayName: `${firstName} ${lastName}` });
        await db.collection("users").doc(userRecord.uid).set({
            userId: userRecord.uid, email, firstName, lastName,
            role: "admin", permissions: permissions || {}, isActive: true,
            createdAt: FieldValue.serverTimestamp(), createdBy: req.user!.uid,
        });
        await logAudit(req.user!.uid, "CREATE_ADMIN", userRecord.uid, "user", { email, firstName, lastName });
        res.json({ success: true, data: { uid: userRecord.uid } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /admin/clients ──────────────────────────────────────────────────────
router.post("/clients", authenticate, requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { email, password, firstName, lastName, phone } = req.body;
        if (!email || !password || !firstName || !lastName) {
            res.status(400).json({ success: false, error: "Missing required fields" }); return;
        }
        const userRecord = await getAuth().createUser({ email, password, displayName: `${firstName} ${lastName}` });
        await db.collection("users").doc(userRecord.uid).set({
            userId: userRecord.uid, email, firstName, lastName,
            phone: phone || null, role: "client", isActive: true,
            requirePasswordChange: true,
            createdAt: FieldValue.serverTimestamp(), createdBy: req.user!.uid,
        });
        await sendNotification(userRecord.uid, "👋 Welcome to STIAM",
            "Your investment account has been created. Log in to explore your portfolio and start investing.", "info");
        await logAudit(req.user!.uid, "CREATE_CLIENT", userRecord.uid, "user", { email, firstName, lastName });
        res.json({ success: true, data: { uid: userRecord.uid } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/admins/:uid/permissions ─────────────────────────────────────
router.patch("/admins/:uid/permissions", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (req.user!.uid !== SUPER_ADMIN_UID) { res.status(403).json({ success: false, error: "Super admin only" }); return; }
    try {
        const db = getFirestore();
        await db.collection("users").doc(String(req.params.uid)).update({ permissions: req.body.permissions });
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/admins/:uid/revoke ─────────────────────────────────────────
router.patch("/admins/:uid/revoke", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (req.user!.uid !== SUPER_ADMIN_UID) { res.status(403).json({ success: false, error: "Super admin only" }); return; }
    try {
        const db = getFirestore();
        await db.collection("users").doc(String(req.params.uid)).update({ role: "client", permissions: {} });
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/rates ─────────────────────────────────────────────────────────
router.get("/rates", authenticate, requireAdmin, async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("rateGuide").doc("current").get();
        res.json({ success: true, data: snap.exists ? snap.data() : {} });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/rates ───────────────────────────────────────────────────────
router.patch("/rates", authenticate, requireAdmin, requirePermission("updateMarket"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { money_market_note, dollar_note, fixed_income_tiers } = req.body;
        await db.collection("rateGuide").doc("current").set({
            money_market_note, dollar_note, fixed_income_tiers,
            updatedAt: FieldValue.serverTimestamp(), updatedBy: req.user!.uid,
        });
        await logAudit(req.user!.uid, "UPDATE_RATES", null, "rateGuide", {});
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/payment-accounts ─────────────────────────────────────────────
router.get("/payment-accounts", authenticate, requireAdmin, async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("settings").doc("paymentAccounts").get();
        res.json({ success: true, data: snap.exists ? snap.data() : {} });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/payment-accounts ───────────────────────────────────────────
router.patch("/payment-accounts", authenticate, requireAdmin, requirePermission("updateMarket"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        await db.collection("settings").doc("paymentAccounts").set({
            ...req.body, updatedAt: FieldValue.serverTimestamp(), updatedBy: req.user!.uid,
        });
        await logAudit(req.user!.uid, "UPDATE_PAYMENT_ACCOUNTS", null, "settings", {});
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── GET /admin/market ────────────────────────────────────────────────────────
router.get("/market", authenticate, requireAdmin, requirePermission("updateMarket"), async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const [indSnap, contentSnap] = await Promise.all([
            db.collection("marketInsights").doc("indicators").get(),
            db.collection("marketInsights").doc("content").get(),
        ]);
        res.json({
            success: true, data: {
                indicators: indSnap.exists ? (indSnap.data()?.items || []) : [],
                news: contentSnap.exists ? (contentSnap.data()?.news || []) : [],
            }
        });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/market/indicators ──────────────────────────────────────────
router.patch("/market/indicators", authenticate, requireAdmin, requirePermission("updateMarket"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        await db.collection("marketInsights").doc("indicators").set(
            { items: req.body.items, updatedAt: FieldValue.serverTimestamp() }, { merge: true }
        );
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /admin/market/news ─────────────────────────────────────────────────
router.patch("/market/news", authenticate, requireAdmin, requirePermission("updateMarket"), async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        await db.collection("marketInsights").doc("content").set(
            { news: req.body.news, updatedAt: FieldValue.serverTimestamp() }, { merge: true }
        );
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PROCESSING HELPERS ───────────────────────────────────────────────────────
async function processNewInvestment(db: FirebaseFirestore.Firestore, req: any, adminUid: string, rateGuide: any) {
    const { userId, details } = req;
    const { amount, productType, preferredStartDate, tenure } = details;
    const startDate = preferredStartDate ? new Date(preferredStartDate) : new Date();
    const maturityDate = new Date(startDate);
    maturityDate.setDate(maturityDate.getDate() + Number(tenure || 365));
    const rate = rateGuide ? pRate(productType, Number(amount), Number(tenure), rateGuide) : 0;
    const currency = pCur(productType);
    const invRef = await db.collection("investments").add({
        userId, productType, currency, principal: Number(amount), interestRate: rate,
        startDate: Timestamp.fromDate(startDate), maturityDate: Timestamp.fromDate(maturityDate),
        status: "active", createdAt: FieldValue.serverTimestamp(), createdBy: adminUid,
    });
    await db.collection("transactions").add({
        userId, investmentId: invRef.id, productType, type: "initial_deposit",
        amount: Number(amount), currency, status: "completed", direction: "in",
        description: "New investment deposit", reference: genRef(),
        createdAt: FieldValue.serverTimestamp(), processedAt: FieldValue.serverTimestamp(), processedBy: adminUid,
    });
}

async function processTopUp(db: FirebaseFirestore.Firestore, req: any, adminUid: string, rateGuide: any) {
    const { userId, details } = req;
    const { amount, productType } = details;
    const tenure = details.tenure || (productType === "money_market_note" ? 90 : 365);
    const startDate = details.preferredStartDate ? new Date(details.preferredStartDate) : new Date();
    const maturityDate = new Date(startDate);
    maturityDate.setDate(maturityDate.getDate() + Number(tenure));
    const rate = rateGuide ? pRate(productType, Number(amount), Number(tenure), rateGuide) : 0;
    const currency = pCur(productType);
    const invRef = await db.collection("investments").add({
        userId, productType, currency, principal: Number(amount), interestRate: rate,
        startDate: Timestamp.fromDate(startDate), maturityDate: Timestamp.fromDate(maturityDate),
        status: "active", createdAt: FieldValue.serverTimestamp(), createdBy: adminUid,
    });
    await db.collection("transactions").add({
        userId, investmentId: invRef.id, productType, type: "topup",
        amount: Number(amount), currency, status: "completed", direction: "in",
        description: "Investment top-up", reference: details.reference || genRef(),
        createdAt: FieldValue.serverTimestamp(), processedAt: FieldValue.serverTimestamp(), processedBy: adminUid,
    });
}

async function processLiquidation(db: FirebaseFirestore.Firestore, req: any, adminUid: string) {
    const { investmentId, details } = req;
    if (!investmentId) throw new Error("investmentId required for liquidation");

    const isWithdrawal = req.type === "withdrawal";
    const { principal, interestEarned, penalty, withholdingTax, currency, productType } = details;

    const grossInterest = parseFloat(Number(interestEarned || 0).toFixed(2));
    const penaltyAmt = parseFloat(Number(penalty || 0).toFixed(2));
    const interestAfterPenalty = parseFloat((grossInterest - penaltyAmt).toFixed(2));
    const wht = parseFloat(Number(withholdingTax || (interestAfterPenalty * 0.10)).toFixed(2));
    const netInterest = parseFloat((interestAfterPenalty - wht).toFixed(2));
    const principalAmt = parseFloat(Number(principal || 0).toFixed(2));
    const totalPayout = parseFloat((principalAmt + netInterest).toFixed(2));
    const sharedRef = genRef();
    const now = new Date();

    await db.collection("investments").doc(investmentId).update({
        status: isWithdrawal ? "withdrawn" : "liquidated",
        liquidatedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
    });

    const batch = db.batch();

    // 1. Credit gross interest IN
    if (grossInterest > 0) {
        batch.set(db.collection("transactions").doc(), {
            userId: req.userId, investmentId, productType,
            type: "interest_payment",
            direction: "in",
            amount: grossInterest,
            currency, status: "completed",
            description: isWithdrawal
                ? "Gross interest credit — maturity payout"
                : "Gross interest credit — early liquidation",
            reference: sharedRef,
            createdAt: Timestamp.fromDate(new Date(now.getTime())),
            processedAt: Timestamp.fromDate(new Date(now.getTime())),
            processedBy: adminUid,
        });
    }

    // 2. Deduct penalty (early liquidation only)
    if (!isWithdrawal && penaltyAmt > 0) {
        batch.set(db.collection("transactions").doc(), {
            userId: req.userId, investmentId, productType,
            type: "penalty_deduction",
            direction: "out",
            amount: penaltyAmt,
            currency, status: "completed",
            description: "Early liquidation penalty — 25% of gross interest",
            reference: sharedRef,
            createdAt: Timestamp.fromDate(new Date(now.getTime() + 1)),
            processedAt: Timestamp.fromDate(new Date(now.getTime() + 1)),
            processedBy: adminUid,
        });
    }

    // 3. Deduct WHT (10% of interest after penalty)
    if (wht > 0) {
        batch.set(db.collection("transactions").doc(), {
            userId: req.userId, investmentId, productType,
            type: "withholding_tax",
            direction: "out",
            amount: wht,
            currency, status: "completed",
            description: isWithdrawal
                ? "Withholding tax — 10% of interest"
                : "Withholding tax — 10% of interest after penalty",
            reference: sharedRef,
            createdAt: Timestamp.fromDate(new Date(now.getTime() + 2)),
            processedAt: Timestamp.fromDate(new Date(now.getTime() + 2)),
            processedBy: adminUid,
        });
    }

    // 4. Final payout — principal + net interest
    batch.set(db.collection("transactions").doc(), {
        userId: req.userId, investmentId, productType,
        type: isWithdrawal ? "withdrawal" : "liquidation",
        direction: "out",
        amount: totalPayout,
        currency, status: "completed",
        description: isWithdrawal
            ? "Full maturity payout — principal + net interest"
            : "Early liquidation payout — principal + net interest (after penalty & WHT)",
        reference: sharedRef,
        withholdingTax: wht,
        penalty: penaltyAmt > 0 ? penaltyAmt : null,
        createdAt: Timestamp.fromDate(new Date(now.getTime() + 3)),
        processedAt: Timestamp.fromDate(new Date(now.getTime() + 3)),
        processedBy: adminUid,
    });

    await batch.commit();
}
async function processRollover(db: FirebaseFirestore.Firestore, req: any, adminUid: string, rateGuide: any) {
    const { userId, investmentId, details } = req;
    const {
        rolloverType, rolloverAmount, payoutAmount,
        productType, currency, tenor, preferredStartDate,
        withholdingTax, originalPrincipal, maturedValue,
    } = details;

    const newPrincipal = Number(rolloverAmount || 0);
    const payout = Number(payoutAmount || 0);
    const wht = Number(withholdingTax || 0);

    // ── Derive interestEarned authoritatively from the investment record ──────
    // Never trust the frontend value alone — compute from Firestore as the source of truth.
    let interestEarned = Number(details.interestEarned || 0);
    if (!interestEarned || interestEarned <= 0) {
        // Fallback: fetch the investment and calculate from its own data
        const invDoc = await db.collection("investments").doc(investmentId).get();
        if (invDoc.exists) {
            const inv = invDoc.data() as any;
            const principal = Number(inv.principal || 0);
            const maturedVal = Number(maturedValue || 0);
            // maturedValue = principal + interest, so interest = maturedValue - principal
            interestEarned = maturedVal > principal ? parseFloat((maturedVal - principal).toFixed(2)) : 0;
            // If maturedValue wasn't sent either, derive from originalPrincipal
            if (!interestEarned) {
                const origPrincipal = Number(originalPrincipal || inv.principal || 0);
                interestEarned = rolloverType === "principal_and_interest"
                    ? parseFloat((newPrincipal - origPrincipal).toFixed(2))
                    : rolloverType === "principal_only"
                        ? parseFloat((payout + wht).toFixed(2))   // payout is net interest, add WHT back
                        : rolloverType === "interest_only"
                            ? parseFloat((newPrincipal).toFixed(2))   // rolloverAmount IS the interest
                            : 0;
            }
        }
    }

    // 1. Mark old investment as rolled_over
    await db.runTransaction(async (t) => {
        const invDoc = await t.get(db.collection("investments").doc(investmentId));
        if (!invDoc.exists) throw new Error("Investment not found");
        const currentStatus = invDoc.data()?.status;
        if (["rolled_over", "liquidated", "withdrawn"].includes(currentStatus)) {
            throw new Error(`Investment already ${currentStatus} — cannot rollover again`);
        }
        t.update(db.collection("investments").doc(investmentId), {
            status: "rolled_over",
            rolledOverAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
        });
    });

    // 2. Create new investment
    const startDate = preferredStartDate ? new Date(preferredStartDate) : new Date();
    const maturityDate = new Date(startDate);
    maturityDate.setDate(maturityDate.getDate() + Number(tenor || 365));
    const rate = rateGuide ? pRate(productType, newPrincipal, Number(tenor), rateGuide) : 0;

    const newInvRef = await db.collection("investments").add({
        userId, productType, currency,
        principal: newPrincipal,
        interestRate: rate,
        startDate: Timestamp.fromDate(startDate),
        maturityDate: Timestamp.fromDate(maturityDate),
        status: "active",
        createdAt: FieldValue.serverTimestamp(),
        createdBy: adminUid,
        rolledOverFrom: investmentId,
    });

    const sharedReference = genRef();
    const now = new Date();
    const batch = db.batch();

    // 3. Interest Earned — always recorded, sorts first via timestamp
    if (interestEarned > 0) {
        const interestRef = db.collection("transactions").doc();
        batch.set(interestRef, {
            userId, investmentId, productType,
            type: "interest_earned",
            amount: interestEarned, currency,
            status: "completed", direction: "in",
            description: "Interest earned on rolled-over investment",
            reference: sharedReference,
            createdAt: Timestamp.fromDate(new Date(now.getTime() - 2)),
            processedAt: Timestamp.fromDate(new Date(now.getTime() - 2)),
            processedBy: adminUid,
        });
    }

    // 4. WHT deduction — recorded if applicable
    if (wht > 0) {
        const whtRef = db.collection("transactions").doc();
        batch.set(whtRef, {
            userId, investmentId, productType,
            type: "withholding_tax",
            amount: wht, currency,
            status: "completed", direction: "out",
            description: "10% Withholding Tax on interest",
            reference: sharedReference,
            createdAt: Timestamp.fromDate(new Date(now.getTime() - 1)),
            processedAt: Timestamp.fromDate(new Date(now.getTime() - 1)),
            processedBy: adminUid,
        });
    }

    // 5. Rollover — neutral entry for the new investment being created
    const rolloverRef = db.collection("transactions").doc();
    batch.set(rolloverRef, {
        userId, investmentId: newInvRef.id, productType,
        type: "rollover",
        amount: newPrincipal, currency,
        status: "completed", direction: "neutral",
        description: `Rollover (${rolloverType}) — new investment created`,
        reference: sharedReference,
        createdAt: Timestamp.fromDate(now),
        processedAt: Timestamp.fromDate(now),
        processedBy: adminUid,
    });

    // 6. Payout to client's bank (only for partial rollovers)
    if (payout > 0) {
        const isReturnOfPrincipal = rolloverType === "interest_only";
        const payoutRef = db.collection("transactions").doc();
        batch.set(payoutRef, {
            userId, investmentId, productType,
            type: isReturnOfPrincipal ? "withdrawal" : "rollover_payout",
            amount: payout, currency,
            status: "completed", direction: "out",
            description: isReturnOfPrincipal
                ? "Principal returned — interest rolled over"
                : "Interest payout (net of WHT) — principal rolled over",
            withholdingTax: wht > 0 ? wht : null,
            reference: sharedReference,
            createdAt: Timestamp.fromDate(new Date(now.getTime() + 1)),
            processedAt: Timestamp.fromDate(new Date(now.getTime() + 1)),
            processedBy: adminUid,
        });
    }

    await batch.commit();
}
// ─── GET /admin/audit-log ─────────────────────────────────────────────────────
router.get("/audit-log", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (req.user!.uid !== SUPER_ADMIN_UID) {
        res.status(403).json({ success: false, error: "Super admin only" });
        return;
    }
    try {
        const db = getFirestore();
        const limit = parseInt(req.query.limit as string) || 100;
        const snap = await db.collection("auditLog")
            .orderBy("timestamp", "desc")
            .limit(limit)
            .get();

        const logs = snap.docs.map(d => ({
            id: d.id,
            ...d.data(),
            timestamp: d.data().timestamp?.toDate()?.toISOString() || null,
        }));

        res.json({ success: true, data: { logs } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});
// ─── GET /admin/me ────────────────────────────────────────────────────────────
router.get("/me", authenticate, requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("users").doc(req.user!.uid).get();
        if (!snap.exists) {
            res.status(404).json({ success: false, error: "User not found" });
            return;
        }
        const data = snap.data()!;
        res.json({
            success: true,
            data: {
                uid: req.user!.uid,
                firstName: data.firstName || "",
                lastName: data.lastName || "",
                email: data.email || "",
                role: data.role,
                permissions: data.permissions || {},
            }
        });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});
export default router;