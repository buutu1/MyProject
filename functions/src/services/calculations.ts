import { RateGuide, RateTier } from "../types";

// ─── Date parsing ─────────────────────────────────────────────────────────────
export function parseDate(val: FirebaseFirestore.Timestamp | Date | null | undefined): Date | null {
    if (!val) return null;
    if (val instanceof Date) return val;
    if (typeof (val as FirebaseFirestore.Timestamp).toDate === "function") {
        return (val as FirebaseFirestore.Timestamp).toDate();
    }
    return null;
}

// ─── Core interest formula ────────────────────────────────────────────────────
// Simple daily interest: principal × rate/100/365 × days
export function calculateInterest(
    principal: number,
    rate: number,
    startDate: FirebaseFirestore.Timestamp | null,
    maturityDate: FirebaseFirestore.Timestamp | null
): number {
    const start = parseDate(startDate);
    if (!start) return 0;

    const maturity = parseDate(maturityDate);
    const today = new Date();
    const endDate = maturity && today > maturity ? maturity : today;

    if (endDate <= start) return 0;

    const days = Math.floor((endDate.getTime() - start.getTime()) / 86400000);
    return parseFloat(((principal * rate) / 100 / 365 * days).toFixed(2));
}

// ─── Interest up to a specific date ──────────────────────────────────────────
export function calculateInterestToDate(
    principal: number,
    rate: number,
    startDate: FirebaseFirestore.Timestamp | null,
    maturityDate: FirebaseFirestore.Timestamp | null,
    targetDate: Date
): number {
    const start = parseDate(startDate);
    if (!start) return 0;

    const maturity = parseDate(maturityDate);
    const endDate = maturity && targetDate > maturity ? maturity : targetDate;

    if (endDate <= start) return 0;

    const days = Math.floor((endDate.getTime() - start.getTime()) / 86400000);
    return parseFloat(((principal * rate) / 100 / 365 * days).toFixed(2));
}

// ─── Interest between two dates ───────────────────────────────────────────────
export function calculateInterestBetween(
    principal: number,
    rate: number,
    startDate: FirebaseFirestore.Timestamp | null,
    maturityDate: FirebaseFirestore.Timestamp | null,
    fromDate: Date,
    toDate: Date
): number {
    const start = parseDate(startDate);
    if (!start) return 0;

    const maturity = parseDate(maturityDate);
    const effectiveStart = start > fromDate ? start : fromDate;
    let effectiveEnd = toDate;
    if (maturity && maturity < toDate) effectiveEnd = maturity;

    if (effectiveEnd <= effectiveStart) return 0;

    const days = Math.floor((effectiveEnd.getTime() - effectiveStart.getTime()) / 86400000);
    return parseFloat(((principal * rate) / 100 / 365 * days).toFixed(2));
}

// ─── Withholding tax ──────────────────────────────────────────────────────────
export function calculateWHT(grossInterest: number): number {
    return parseFloat((grossInterest * 0.10).toFixed(2));
}

// ─── Liquidation penalty ──────────────────────────────────────────────────────
export function calculatePenalty(grossInterest: number): number {
    return parseFloat((grossInterest * 0.25).toFixed(2));
}

// ─── Is investment matured? ───────────────────────────────────────────────────
export function isMatureNow(maturityDate: FirebaseFirestore.Timestamp | null): boolean {
    if (!maturityDate) return false;
    const d = parseDate(maturityDate);
    if (!d) return false;
    return new Date() >= d;
}

// ─── Term progress percentage ─────────────────────────────────────────────────
export function calcProgress(
    startDate: FirebaseFirestore.Timestamp | null,
    maturityDate: FirebaseFirestore.Timestamp | null
): number {
    const start = parseDate(startDate);
    const end = parseDate(maturityDate);
    if (!start || !end) return 0;
    const now = new Date();
    const total = end.getTime() - start.getTime();
    const elapsed = now.getTime() - start.getTime();
    return Math.min(100, Math.max(0, parseFloat(((elapsed / total) * 100).toFixed(1))));
}

// ─── Maturity payout (for aging sheet) ───────────────────────────────────────
export function calcMaturityPayout(principal: number, rate: number, startDate: FirebaseFirestore.Timestamp | null, maturityDate: FirebaseFirestore.Timestamp | null) {
    const start = parseDate(startDate);
    const maturity = parseDate(maturityDate);
    if (!start || !maturity) return { grossInterest: 0, wht: 0, netInterest: 0, totalPayout: principal, days: 0 };

    const days = Math.max(0, Math.round((maturity.getTime() - start.getTime()) / 86400000));
    const grossInterest = parseFloat(((principal * rate) / 100 / 365 * days).toFixed(2));
    const wht = calculateWHT(grossInterest);
    const netInterest = parseFloat((grossInterest - wht).toFixed(2));
    return { grossInterest, wht, netInterest, totalPayout: principal + netInterest, days };
}

// ─── Days until maturity ──────────────────────────────────────────────────────
export function daysUntilMaturity(maturityDate: FirebaseFirestore.Timestamp | null): number | null {
    const mat = parseDate(maturityDate);
    if (!mat) return null;
    return Math.round((mat.getTime() - new Date().getTime()) / 86400000);
}

// ─── Format currency ──────────────────────────────────────────────────────────
export function formatCurrency(amount: number, currency: "NGN" | "USD" = "NGN"): string {
    const symbol = currency === "USD" ? "$" : "₦";
    return symbol + Number(amount).toLocaleString("en-NG", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

// ─── Generate transaction reference ──────────────────────────────────────────
export function genRef(): string {
    return `TXN-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

// ─── Rate guide helpers ───────────────────────────────────────────────────────
export function tenorKey(days: number): keyof RateTier {
    if (days <= 35) return "d30";
    if (days <= 70) return "d60";
    if (days <= 120) return "d90";
    if (days <= 270) return "d180";
    return "d365";
}

export function pRate(
    productType: string,
    principal: number,
    tenure: number,
    rateGuide: RateGuide
): number {
    if (productType === "money_market_note") return rateGuide.money_market_note;
    if (productType === "dollar_note") return rateGuide.dollar_note;
    if (productType === "fixed_income_note") {
        const key = tenorKey(tenure);
        const tier = rateGuide.fixed_income_tiers.find(
            (t) => principal >= t.minAmt && principal <= t.maxAmt
        );
        if (tier) return Number(tier[key]) || 0;
        const last = rateGuide.fixed_income_tiers[rateGuide.fixed_income_tiers.length - 1];
        return last ? Number(last[key]) || 0 : 0;
    }
    return 0;
}

export function pCur(productType: string): "NGN" | "USD" {
    return productType === "dollar_note" ? "USD" : "NGN";
}

export function pLabel(productType: string): string {
    const labels: Record<string, string> = {
        money_market_note: "Money Market Fund",
        fixed_income_note: "Fixed Income Note",
        dollar_note: "Dollar Note",
    };
    return labels[productType] || productType;
}

// ─── Liquidation / Withdrawal full breakdown ──────────────────────────────────
export function calcPayoutBreakdown(
    principal: number,
    grossInterest: number,
    isEarlyLiquidation: boolean
): {
    grossInterest: number;
    penaltyAmt: number;
    interestAfterPenalty: number;
    wht: number;
    netInterest: number;
    totalPayout: number;
} {
    const penaltyAmt = isEarlyLiquidation ? calculatePenalty(grossInterest) : 0;
    const interestAfterPenalty = parseFloat((grossInterest - penaltyAmt).toFixed(2));
    const wht = calculateWHT(interestAfterPenalty);  // WHT on post-penalty interest
    const netInterest = parseFloat((interestAfterPenalty - wht).toFixed(2));
    const totalPayout = parseFloat((principal + netInterest).toFixed(2));
    return { grossInterest, penaltyAmt, interestAfterPenalty, wht, netInterest, totalPayout };
}