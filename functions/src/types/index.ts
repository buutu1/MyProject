// ─── USER ────────────────────────────────────────────────────────────────────
export interface UserRecord {
    uid: string;
    email: string;
    firstName: string;
    lastName: string;
    middleName?: string;
    phone?: string;
    address?: string;
    nationality?: string;
    occupation?: string;
    employmentStatus?: string;
    natureBusiness?: string;
    annualIncome?: number;
    gender?: string;
    maritalStatus?: string;
    dateOfBirth?: string;
    idType?: string;
    idNumber?: string;
    nokName?: string;
    nokRelationship?: string;
    nokPhone?: string;
    nokAddress?: string;
    photoURL?: string;
    role: "client" | "admin" | "deleted";
    isActive: boolean;
    requirePasswordChange?: boolean;
    profileComplete?: boolean;
    permissions?: AdminPermissions;
    settlementBank?: SettlementBank;
    createdAt?: FirebaseFirestore.Timestamp;
}

export interface AdminPermissions {
    viewClients: boolean;
    manageRequests: boolean;
    addInvestments: boolean;
    sendNotifications: boolean;
    viewReports: boolean;
    updateMarket: boolean;
}

export interface SettlementBank {
    bankName: string;
    accountNumber: string;
    accountName: string;
    bvn?: string;
}

// ─── INVESTMENT ──────────────────────────────────────────────────────────────
export interface Investment {
    id: string;
    userId: string;
    productType: "money_market_note" | "fixed_income_note" | "dollar_note";
    currency: "NGN" | "USD";
    principal: number;
    interestRate: number;
    startDate: FirebaseFirestore.Timestamp;
    maturityDate: FirebaseFirestore.Timestamp;
    status: "active" | "matured" | "liquidated";
    createdAt?: FirebaseFirestore.Timestamp;
    createdBy?: string;
    rolledOverFrom?: string;
    liquidatedAt?: FirebaseFirestore.Timestamp;
}

// ─── REQUEST ─────────────────────────────────────────────────────────────────
export type RequestType =
    | "new_investment"
    | "topup"
    | "rollover"
    | "liquidation"
    | "withdrawal"
    | "bank_account_change"
    | "statement_request";

export interface InvestmentRequest {
    id: string;
    userId: string;
    investmentId?: string;
    type: RequestType;
    status: "pending" | "approved" | "rejected";
    details: RequestDetails;
    adminNote?: string;
    processedAt?: FirebaseFirestore.Timestamp;
    processedBy?: string;
    createdAt?: FirebaseFirestore.Timestamp;
}

export interface RequestDetails {
    productType?: string;
    amount?: number;
    tenure?: number;
    currency?: string;
    preferredStartDate?: string;
    notes?: string;
    receiptURL?: string;
    receiptFileName?: string;
    receiptFileType?: string;
    // Rollover specific
    rolloverType?: "both" | "principal" | "interest";
    rolloverAmount?: number;
    payoutAmount?: number;
    withholdingTax?: number;
    grossInterestPayout?: number;
    originalPrincipal?: number;
    interestEarned?: number;
    tenor?: number;
    bankAccount?: string;
    bankName?: string;
    accountName?: string;
    // Liquidation specific
    principal?: number;
    penalty?: number;
    netPayout?: number;
}

// ─── TRANSACTION ─────────────────────────────────────────────────────────────
export interface Transaction {
    id: string;
    userId: string;
    investmentId?: string;
    productType?: string;
    type: string;
    amount: number;
    currency: "NGN" | "USD";
    direction: "in" | "out" | "neutral";
    status: string;
    description?: string;
    reference?: string;
    penalty?: number;
    withholdingTax?: number;
    grossAmount?: number;
    createdAt?: FirebaseFirestore.Timestamp;
    processedAt?: FirebaseFirestore.Timestamp;
    processedBy?: string;
}

// ─── NOTIFICATION ────────────────────────────────────────────────────────────
export interface Notification {
    id: string;
    userId: string | null;
    title: string;
    message: string;
    type: string;
    isRead: boolean;
    createdAt?: FirebaseFirestore.Timestamp;
    sentBy?: string;
}

// ─── RATE GUIDE ──────────────────────────────────────────────────────────────
export interface RateTier {
    label: string;
    minAmt: number;
    maxAmt: number;
    d30: number;
    d60: number;
    d90: number;
    d180: number;
    d365: number;
}

export interface RateGuide {
    money_market_note: number;
    dollar_note: number;
    fixed_income_tiers: RateTier[];
    updatedAt?: FirebaseFirestore.Timestamp;
    updatedBy?: string;
}

// ─── PAYMENT ACCOUNTS ────────────────────────────────────────────────────────
export interface PaymentAccounts {
    NGN: { bankName: string; accountNumber: string; accountName: string };
    USD: { bankName: string; accountNumber: string; accountName: string };
}

// ─── MARKET ──────────────────────────────────────────────────────────────────
export interface MarketIndicator {
    name: string;
    value: string;
    change: string;
    trend: "up" | "down" | "neutral";
    period?: string;
    description?: string;
}

export interface NewsArticle {
    category: string;
    date: string;
    title: string;
    excerpt: string;
    url?: string;
}

// ─── API RESPONSE ─────────────────────────────────────────────────────────────
export interface ApiResponse<T = unknown> {
    success: boolean;
    data?: T;
    error?: string;
}

// ─── EXPRESS REQUEST EXTENSION ───────────────────────────────────────────────
import { Request } from "express";

export interface AuthenticatedRequest extends Request {
    user?: {
        uid: string;
        email?: string;
        role?: string;
        permissions?: AdminPermissions;
    };
}