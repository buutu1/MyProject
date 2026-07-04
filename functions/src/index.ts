import { setGlobalOptions } from "firebase-functions";
import { onRequest } from "firebase-functions/https";
import * as admin from "firebase-admin";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dashboardRouter from "./routes/dashboard";
import notificationsRouter from "./routes/notifications";
import portfolioRouter from "./routes/portfolio";
import ratesRouter from "./routes/rates";
import transactionsRouter from "./routes/transactions";
import settingsRouter from "./routes/settings";
import supportRouter from "./routes/support";
import marketRouter from "./routes/market";
import adminRouter from "./routes/admin";
import { onSchedule } from "firebase-functions/v2/scheduler";

// ─── Initialize Firebase Admin ────────────────────────────────────────────────
admin.initializeApp();

// ─── Global function options ──────────────────────────────────────────────────
setGlobalOptions({ maxInstances: 10, minInstances: 1, region: "us-central1" });

// ─── Express app ──────────────────────────────────────────────────────────────
const app = express();

app.use(helmet());
app.use(cors({ origin: true }));
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use("/dashboard", dashboardRouter);
app.use("/notifications", notificationsRouter);

app.use("/portfolio", portfolioRouter);
app.use("/rates", ratesRouter);
app.use("/transactions", transactionsRouter);
app.use("/settings", settingsRouter);
app.use("/support", supportRouter);
app.use("/market", marketRouter);
app.use("/admin", adminRouter);

// ─── Health check ─────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
    res.json({ success: true, message: "STIAM API is running" });
});

// ─── 404 handler ─────────────────────────────────────────────────────────────
app.use((_req, res) => {
    res.status(404).json({ success: false, error: "Route not found" });
});

// ─── SCHEDULED: Check for matured investments daily ───────────────────────────
export const checkMaturedInvestments = onSchedule(
    {
        schedule: "every 24 hours",
        timeZone: "Africa/Lagos",
        region: "us-central1",
    },
    async () => {
        const db = getFirestore();
        const now = new Date();

        const TERMINAL = ["liquidated", "matured", "rolled_over", "withdrawn"];

        // Find all active investments whose maturity date has passed
        const snap = await db.collection("investments")
            .where("status", "==", "active")
            .get();

        const batch = db.batch();
        const notificationsToSend: Array<{ userId: string; title: string; message: string }> = [];

        snap.docs.forEach((d) => {
            const inv = d.data();
            if (TERMINAL.includes(inv.status)) return;

            const maturityDate = inv.maturityDate?.toDate?.() || null;
            if (!maturityDate) return;

            if (now >= maturityDate) {
                // Mark as matured
                batch.update(d.ref, {
                    status: "matured",
                    maturedAt: FieldValue.serverTimestamp(),
                    updatedAt: FieldValue.serverTimestamp(),
                });

                notificationsToSend.push({
                    userId: inv.userId,
                    title: "🔔 Investment Matured",
                    message: `Your ${inv.productType?.replace(/_/g, " ")} investment of ${inv.currency === "USD" ? "$" : "₦"}${Number(inv.principal || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })} has matured. Please log in to choose your next action — rollover or withdrawal.`,
                });
            }
        });

        await batch.commit();

        // Send notifications for each matured investment
        for (const notif of notificationsToSend) {
            await db.collection("notifications").add({
                userId: notif.userId,
                title: notif.title,
                message: notif.message,
                type: "maturity",
                isRead: false,
                createdAt: FieldValue.serverTimestamp(),
            });
        }

        console.log(`Maturity check complete. ${notificationsToSend.length} investment(s) matured.`);
    }
);

// ─── SCHEDULED: 7-day maturity reminder ──────────────────────────────────────
export const maturityReminder = onSchedule(
    {
        schedule: "every 24 hours",
        timeZone: "Africa/Lagos",
        region: "us-central1",
    },
    async () => {
        const db = getFirestore();
        const now = new Date();
        const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
        const in8Days = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000);

        const snap = await db.collection("investments")
            .where("status", "==", "active")
            .get();

        for (const d of snap.docs) {
            const inv = d.data();
            const maturityDate = inv.maturityDate?.toDate?.() || null;
            if (!maturityDate) continue;

            // Only notify if maturity falls within the next 7–8 days window
            if (maturityDate >= in7Days && maturityDate < in8Days) {
                await db.collection("notifications").add({
                    userId: inv.userId,
                    title: "⏰ Investment Maturing Soon",
                    message: `Your ${inv.productType?.replace(/_/g, " ")} investment of ${inv.currency === "USD" ? "$" : "₦"}${Number(inv.principal || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })} matures in 7 days on ${maturityDate.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}. Log in to plan your next action.`,
                    type: "maturity",
                    isRead: false,
                    createdAt: FieldValue.serverTimestamp(),
                });
            }
        }

        console.log("7-day maturity reminder check complete.");
    }
);
// ─── Export as Firebase Cloud Function ───────────────────────────────────────
export const api = onRequest(app);