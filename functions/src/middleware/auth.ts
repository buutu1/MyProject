import { Response, NextFunction } from "express";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { AuthenticatedRequest } from "../types";

const SUPER_ADMIN_UID = "2OnH6c266Cdlo0fxU6XY08UwRU83";

// ─── Verify Firebase ID token ─────────────────────────────────────────────────
export async function authenticate(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
): Promise<void> {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.status(401).json({ success: false, error: "Unauthorized: No token provided" });
        return;
    }

    const token = authHeader.split("Bearer ")[1];

    try {
        const decoded = await getAuth().verifyIdToken(token);
        const db = getFirestore();
        const userSnap = await db.collection("users").doc(decoded.uid).get();
        const userData = userSnap.exists ? userSnap.data() : {};

        req.user = {
            uid: decoded.uid,
            email: decoded.email,
            role: userData?.role || "client",
            permissions: userData?.permissions || {},
        };

        next();
    } catch (err) {
        res.status(401).json({ success: false, error: "Unauthorized: Invalid token" });
    }
}

// ─── Require admin role ───────────────────────────────────────────────────────
export async function requireAdmin(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
): Promise<void> {
    if (!req.user) {
        res.status(401).json({ success: false, error: "Unauthorized" });
        return;
    }

    const isSuperAdmin = req.user.uid === SUPER_ADMIN_UID;
    const isAdmin = req.user.role === "admin";

    if (!isSuperAdmin && !isAdmin) {
        res.status(403).json({ success: false, error: "Forbidden: Admin access required" });
        return;
    }

    next();
}

// ─── Require specific admin permission ───────────────────────────────────────
export function requirePermission(permission: string) {
    return async (
        req: AuthenticatedRequest,
        res: Response,
        next: NextFunction
    ): Promise<void> => {
        if (!req.user) {
            res.status(401).json({ success: false, error: "Unauthorized" });
            return;
        }

        const isSuperAdmin = req.user.uid === SUPER_ADMIN_UID;
        if (isSuperAdmin) { next(); return; }

        const perms = req.user.permissions as Record<string, boolean> | undefined;
        if (!perms || !perms[permission]) {
            res.status(403).json({ success: false, error: `Forbidden: Missing permission: ${permission}` });
            return;
        }

        next();
    };
}