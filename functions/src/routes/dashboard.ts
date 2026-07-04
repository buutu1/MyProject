import { Router, Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { AuthenticatedRequest } from "../types";
import { authenticate } from "../middleware/auth";
import {
    calculateInterest,
    calculateInterestToDate,
    calculateInterestBetween,
    isMatureNow,
    pCur,
    pLabel,
    calcProgress,
} from "../services/calculations";

const router = Router();

// ─── GET /api/dashboard ───────────────────────────────────────────────────────
router.get("/", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const startOfYear = new Date(now.getFullYear(), 0, 1);

        // ── Fetch all data in parallel ──────────────────────────────────────────────
        const [userSnap, invSnap, reqSnap, marketSnap] = await Promise.all([
            db.collection("users").doc(uid).get(),
            db.collection("investments").where("userId", "==", uid).get(),
            db.collection("requests").where("userId", "==", uid).where("status", "==", "approved").get(),
            db.collection("marketInsights").doc("indicators").get(),
        ]);

        const userData = userSnap.data() || {};
        const allInvestments = invSnap.docs.map((d) => ({ id: d.id, ...d.data() })) as any[];

        const paidOutIds = new Set<string>();
        reqSnap.docs.forEach((d) => {
            const r = d.data();
            if (["withdrawal", "liquidation", "rollover"].includes(r.type) && r.investmentId) {
                paidOutIds.add(r.investmentId);
            }
        });

        let usdToNgn = 1580;
        try {
            if (marketSnap.exists) {
                const items: any[] = marketSnap.data()?.items || [];
                const rateItem = items.find((i: any) => {
                    const label = (i.name || i.title || "").toLowerCase().replace(/[\s\/\-_]/g, "");
                    return label.includes("ngnusd") || label.includes("usdngn") ||
                        label.includes("exchangerate") || label.includes("fxrate");
                });
                if (rateItem) {
                    const parsed = parseFloat((rateItem.value || "").toString().replace(/[^0-9.]/g, ""));
                    if (!isNaN(parsed) && parsed > 0) usdToNgn = parsed;
                }
            }
        } catch { /* use fallback */ }

        // ── Calculate stats ─────────────────────────────────────────────────────
        let totalPortfolioValue = 0;
        let totalPortfolioSOM = 0;
        let totalReturns = 0;
        let totalReturnsYTD = 0;
        let totalReturnsThisMonth = 0;
        let activeCount = 0;
        let totalRates = 0;
        let rateCount = 0;
        let newThisMonth = 0;
        let totalDaysActive = 0;
        let investmentCount = 0;

        const activeInvestments: any[] = [];

        allInvestments.forEach((inv) => {
            if (paidOutIds.has(inv.id)) return;
            if (inv.status === "liquidated") return;

            const toNgn = pCur(inv.productType) === "USD" ? usdToNgn : 1;
            const isMatured = isMatureNow(inv.maturityDate);
            const principal = Number(inv.principal || 0);
            const rate = Number(inv.interestRate || 0);

            const interestToday = calculateInterest(principal, rate, inv.startDate, inv.maturityDate);
            const interestSOM = calculateInterestToDate(principal, rate, inv.startDate, inv.maturityDate, startOfMonth);
            const interestYTD = calculateInterestBetween(principal, rate, inv.startDate, inv.maturityDate, startOfYear, now);
            const interestThisMonth = calculateInterestBetween(principal, rate, inv.startDate, inv.maturityDate, startOfMonth, now);

            totalPortfolioValue += (principal + interestToday) * toNgn;
            totalPortfolioSOM += (principal + interestSOM) * toNgn;
            totalReturns += interestToday * toNgn;
            totalReturnsYTD += interestYTD * toNgn;
            totalReturnsThisMonth += interestThisMonth * toNgn;

            if (!isMatured) activeCount++;

            totalRates += rate;
            rateCount++;

            if (inv.createdAt && inv.createdAt.toDate() >= startOfMonth) newThisMonth++;

            // Track how many days this investment has been active
            if (inv.startDate) {
                const startMs = inv.startDate.toDate().getTime();
                const daysActive = Math.floor((now.getTime() - startMs) / 86400000);
                totalDaysActive += Math.max(0, daysActive);
                investmentCount++;
            }

            activeInvestments.push({
                id: inv.id,
                productType: inv.productType,
                productLabel: pLabel(inv.productType),
                currency: pCur(inv.productType),
                principal,
                interestRate: rate,
                currentValue: parseFloat((principal + interestToday).toFixed(2)),
                interestEarned: interestToday,
                startDate: inv.startDate?.toDate()?.toISOString() || null,
                maturityDate: inv.maturityDate?.toDate()?.toISOString() || null,
                status: isMatured ? "matured" : inv.status,
                progress: calcProgress(inv.startDate, inv.maturityDate),
            });
        });

        const avgDaysActive = investmentCount > 0 ? Math.round(totalDaysActive / investmentCount) : 0;
        const avgRate = rateCount > 0 ? parseFloat((totalRates / rateCount).toFixed(1)) : 0;
        const portfolioChangePct = totalPortfolioSOM > 0
            ? parseFloat((((totalPortfolioValue - totalPortfolioSOM) / totalPortfolioSOM) * 100).toFixed(2))
            : 0;

        // ── Fetch recent transactions ───────────────────────────────────────────
        const txnSnap = await db.collection("transactions")
            .where("userId", "==", uid)
            .orderBy("createdAt", "desc")
            .limit(5)
            .get();

        const recentTransactions = txnSnap.docs.map((d) => {
            const t = d.data();
            return {
                id: d.id,
                type: t.type,
                amount: t.amount,
                currency: t.currency,
                direction: t.direction,
                description: t.description || "",
                reference: t.reference || "",
                status: t.status,
                productType: t.productType,
                createdAt: t.createdAt?.toDate()?.toISOString() || null,
            };
        });

        // ── Build chart data ────────────────────────────────────────────────────
        const chartData = buildChartData(allInvestments, paidOutIds, 90, usdToNgn);

        res.json({
            success: true,
            data: {
                user: {
                    firstName: userData.firstName || "",
                    lastName: userData.lastName || "",
                    photoURL: userData.photoURL || null,
                },
                stats: {
                    totalPortfolioValue: parseFloat(totalPortfolioValue.toFixed(2)),
                    portfolioChangePct,
                    totalReturns: parseFloat(totalReturns.toFixed(2)),
                    totalReturnsYTD: parseFloat(totalReturnsYTD.toFixed(2)),
                    totalReturnsThisMonth: parseFloat(totalReturnsThisMonth.toFixed(2)),
                    activeCount,
                    avgRate,
                    newThisMonth,
                    usdToNgn,
                    totalInterestEarned: parseFloat(totalReturns.toFixed(2)),
                    avgDaysActive,
                },
                activeInvestments: activeInvestments.slice(0, 3),
                chartInvestments: activeInvestments,
                recentTransactions,
                chartData,
            },
        });
    } catch (err: any) {
        console.error("Dashboard error:", err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── Chart data builder ───────────────────────────────────────────────────────
function buildChartData(
    investments: any[],
    paidOutIds: Set<string>,
    daysBack: number,
    usdToNgn: number
) {
    const today = new Date();
    today.setHours(23, 59, 59, 0);

    let stepDays: number;
    if (daysBack <= 30) stepDays = 1;
    else if (daysBack <= 90) stepDays = 3;
    else if (daysBack <= 180) stepDays = 7;
    else stepDays = 14;

    const labels: string[] = [];
    const values: number[] = [];

    for (let i = daysBack; i >= 0; i -= stepDays) {
        const pointDate = new Date(today);
        pointDate.setDate(today.getDate() - i);
        pointDate.setHours(23, 59, 59, 0);

        labels.push(pointDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" }));

        let total = 0;
        investments.forEach((inv) => {
            if (paidOutIds.has(inv.id)) return;
            if (!inv.startDate) return;

            const start = inv.startDate.toDate();
            if (pointDate < start) return;

            if (inv.status === "liquidated") {
                const closedAt = inv.liquidatedAt?.toDate?.() || null;
                if (closedAt && pointDate > closedAt) return;
            }

            const interest = calculateInterestToDate(
                Number(inv.principal),
                Number(inv.interestRate),
                inv.startDate,
                inv.maturityDate,
                pointDate
            );

            const toNgn = pCur(inv.productType) === "USD" ? usdToNgn : 1;
            total += (Number(inv.principal) + interest) * toNgn;
        });

        values.push(Math.round(total));
    }

    return { labels, values };
}
// ─── GET /dashboard/chart?days=90 ─────────────────────────────────────────────
router.get("/chart", authenticate, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
        const db = getFirestore();
        const uid = req.user!.uid;
        const daysBack = parseInt(req.query.days as string) || 90;

        // Fetch investments, paid-out IDs, and live exchange rate all at once
        const [invSnap, reqSnap, marketSnap] = await Promise.all([
            db.collection("investments").where("userId", "==", uid).get(),
            db.collection("requests").where("userId", "==", uid).where("status", "==", "approved").get(),
            db.collection("marketInsights").doc("indicators").get(),
        ]);

        const allInvestments = invSnap.docs.map(d => ({ id: d.id, ...d.data() })) as any[];

        const paidOutIds = new Set<string>();
        reqSnap.docs.forEach(d => {
            const r = d.data();
            if (["withdrawal", "liquidation", "rollover"].includes(r.type) && r.investmentId) {
                paidOutIds.add(r.investmentId);
            }
        });

        // Resolve live exchange rate — same logic as the main dashboard route
        let usdToNgn = 1580;
        try {
            if (marketSnap.exists) {
                const items: any[] = marketSnap.data()?.items || [];
                const rateItem = items.find((i: any) => {
                    const label = (i.name || i.title || "").toLowerCase().replace(/[\s\/\-_]/g, "");
                    return label.includes("ngnusd") || label.includes("usdngn") ||
                        label.includes("exchangerate") || label.includes("fxrate");
                });
                if (rateItem) {
                    const parsed = parseFloat((rateItem.value || "").toString().replace(/[^0-9.]/g, ""));
                    if (!isNaN(parsed) && parsed > 0) usdToNgn = parsed;
                }
            }
        } catch { /* use fallback */ }

        const chartData = buildChartData(allInvestments, paidOutIds, daysBack, usdToNgn);
        res.json({ success: true, data: chartData });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
});
export default router;