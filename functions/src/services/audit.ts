import { getFirestore, FieldValue } from "firebase-admin/firestore";

export async function logAudit(
    adminUid: string,
    action: string,
    targetId: string | null,
    targetType: string,
    details: Record<string, any> = {}
): Promise<void> {
    try {
        const db = getFirestore();
        await db.collection("auditLog").add({
            adminUid,
            action,
            targetId: targetId || null,
            targetType,
            details,
            timestamp: FieldValue.serverTimestamp(),
        });
    } catch (err) {
        console.error("Audit log failed:", err);
    }
}