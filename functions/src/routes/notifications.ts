import { Router, Response } from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { AuthenticatedRequest } from "../types";
import { authenticate } from "../middleware/auth";

const router = Router();

// ─── GET /notifications ───────────────────────────────────────────────────────
router.get("/", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;

        const [personalSnap, broadcastSnap] = await Promise.all([
            db.collection("notifications")
                .where("userId", "==", uid)
                .orderBy("createdAt", "desc")
                .limit(20)
                .get(),
            db.collection("notifications")
                .where("userId", "==", null)
                .orderBy("createdAt", "desc")
                .limit(10)
                .get(),
        ]);

        const notifications: any[] = [];
        personalSnap.forEach((d) => notifications.push({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate()?.toISOString() || null }));
        broadcastSnap.forEach((d) => notifications.push({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate()?.toISOString() || null }));
        notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        res.json({ success: true, data: { notifications } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /notifications/:id/read ───────────────────────────────────────────
router.patch("/:id/read", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const uid = req.user!.uid;

        const notifSnap = await db.collection("notifications").doc(id).get();
        if (!notifSnap.exists) {
            res.status(404).json({ success: false, error: "Notification not found" });
            return;
        }

        // Only allow marking own notifications as read
        const notifData = notifSnap.data();
        if (notifData?.userId !== uid && notifData?.userId !== null) {
            res.status(403).json({ success: false, error: "Forbidden" });
            return;
        }

        await db.collection("notifications").doc(id).update({ isRead: true });
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /notifications/read-all ───────────────────────────────────────────
router.patch("/read-all", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;

        const snap = await db.collection("notifications")
            .where("userId", "==", uid)
            .where("isRead", "==", false)
            .get();

        const batch = db.batch();
        snap.docs.forEach((d) => batch.update(d.ref, { isRead: true }));
        await batch.commit();

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

export default router;