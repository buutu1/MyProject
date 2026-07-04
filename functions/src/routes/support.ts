import { Router, Response } from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { AuthenticatedRequest } from "../types";
import { authenticate, requireAdmin } from "../middleware/auth";
import { logAudit } from "../services/audit";

const router = Router();

// ─── POST /support/tickets ────────────────────────────────────────────────────
router.post("/tickets", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { name, email, phone, category, subject, message } = req.body;

        if (!name || !email || !category || !subject || !message) {
            res.status(400).json({ success: false, error: "Missing required fields" });
            return;
        }

        await db.collection("supportTickets").add({
            userId: req.user!.uid,
            name, email,
            phone: phone || null,
            category, subject, message,
            status: "open",
            createdAt: FieldValue.serverTimestamp(),
        });

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});
// ─── GET /support/tickets ─────────────────────────────────────────────────────
router.get("/tickets", authenticate, requireAdmin, async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("supportTickets")
            .orderBy("createdAt", "desc")
            .get();

        const tickets = snap.docs.map(d => ({
            id: d.id,
            ...d.data(),
            createdAt: d.data().createdAt?.toDate()?.toISOString() || null,
            resolvedAt: d.data().resolvedAt?.toDate()?.toISOString() || null,
        }));

        res.json({ success: true, data: { tickets } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /support/tickets/:id ───────────────────────────────────────────────
router.patch("/tickets/:id", authenticate, requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { status, adminNote } = req.body;

        await db.collection("supportTickets").doc(String(req.params.id)).update({
            status: status || "resolved",
            adminNote: adminNote || null,
            resolvedAt: FieldValue.serverTimestamp(),
            resolvedBy: req.user!.uid,
        });
        await logAudit(req.user!.uid, "RESOLVE_TICKET", String(req.params.id), "supportTicket", {
            status: status || "resolved", adminNote: adminNote || null
        });
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});
export default router;