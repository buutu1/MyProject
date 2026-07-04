import { getFirestore, FieldValue } from "firebase-admin/firestore";

export async function sendNotification(
    userId: string,
    title: string,
    message: string,
    type = "info",
    sentBy?: string
): Promise<void> {
    try {
        const db = getFirestore();
        await db.collection("notifications").add({
            userId,
            title,
            message,
            type,
            isRead: false,
            createdAt: FieldValue.serverTimestamp(),
            ...(sentBy ? { sentBy } : {}),
        });
    } catch (err) {
        console.error("Failed to send notification:", err);
    }
}