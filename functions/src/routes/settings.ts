import { Router, Response } from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { AuthenticatedRequest } from "../types";
import { authenticate } from "../middleware/auth";
const router = Router();

// ─── GET /settings/profile ────────────────────────────────────────────────────
router.get("/profile", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const snap = await db.collection("users").doc(req.user!.uid).get();
        if (!snap.exists) {
            res.status(404).json({ success: false, error: "User not found" });
            return;
        }
        const data = snap.data()!;
        // Return permissions for admin users, strip for clients
        if (data.role === 'admin') {
            res.json({ success: true, data });
        } else {
            const { permissions, ...safeData } = data;
            res.json({ success: true, data: safeData });
        }
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /settings/profile ──────────────────────────────────────────────────
router.patch("/profile", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;
        const allowed = [
            "firstName", "lastName", "middleName", "phone", "address",
            "nationality", "occupation", "employmentStatus", "natureBusiness",
            "annualIncome", "gender", "maritalStatus", "dateOfBirth",
            "idType", "idNumber", "nokName", "nokRelationship",
            "nokPhone", "nokAddress", "photoURL", "profileComplete",
            "requirePasswordChange", "passwordChangedAt"
        ];
        const updateData: Record<string, any> = {};
        allowed.forEach(field => {
            if (req.body[field] !== undefined) updateData[field] = req.body[field];
        });
        await db.collection("users").doc(uid).update(updateData);
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── PATCH /settings/bank ─────────────────────────────────────────────────────
router.patch("/bank", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { bankName, accountNumber, accountName, bvn } = req.body;
        if (!bankName || !accountNumber || !accountName) {
            res.status(400).json({ success: false, error: "bankName, accountNumber and accountName are required" });
            return;
        }
        await db.collection("users").doc(req.user!.uid).update({
            settlementBank: { bankName, accountNumber, accountName, bvn: bvn || null }
        });
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});
// ─── PATCH /settings/preferences ─────────────────────────────────────────────
router.patch("/preferences", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const updates: Record<string, any> = {};
        Object.entries(req.body).forEach(([key, value]) => {
            updates[`preferences.${key}`] = value;
        });
        await db.collection("users").doc(req.user!.uid).update(updates);
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /settings/photo-url ─────────────────────────────────────────────────
router.post("/photo-url", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const uid = req.user!.uid;
        const { fileName, fileType } = req.body;
        if (!fileName || !fileType) {
            res.status(400).json({ success: false, error: "fileName and fileType are required" });
            return;
        }
        const storage = getStorage();
        const bucket = storage.bucket();
        const filePath = `profile_pictures/${uid}/${Date.now()}_${fileName}`;
        const file = bucket.file(filePath);
        const [signedUrl] = await file.getSignedUrl({
            action: "write",
            expires: Date.now() + 10 * 60 * 1000,
            contentType: fileType,
        });
        const fileUrl = `https://storage.googleapis.com/${bucket.name}/${filePath}`;
        res.json({ success: true, data: { signedUrl, fileUrl } });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /settings/requests/bank-change ─────────────────────────────────────
router.post("/requests/bank-change", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { requestType, bankName, accountNumber, accountName } = req.body;
        if (!bankName || !accountNumber || !accountName) {
            res.status(400).json({ success: false, error: "Missing required fields" });
            return;
        }
        await db.collection("requests").add({
            userId: req.user!.uid,
            type: "bank_account_change",
            status: "pending",
            details: { requestType, bankName, accountNumber, accountName },
            createdAt: FieldValue.serverTimestamp(),
        });
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── POST /settings/requests/danger ──────────────────────────────────────────
router.post("/requests/danger", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const { type, reason } = req.body;
        if (!type) {
            res.status(400).json({ success: false, error: "type is required" });
            return;
        }
        await db.collection("requests").add({
            userId: req.user!.uid,
            type,
            status: "pending",
            details: { reason: reason || null },
            createdAt: FieldValue.serverTimestamp(),
        });
        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});
export default router;