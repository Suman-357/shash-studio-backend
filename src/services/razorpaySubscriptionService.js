const crypto = require("crypto");
const razorpay = require("../config/razorpay");

const VALID_BILLING_MODES = ["one_time", "subscription", "both"];
const VALID_PERIODS = ["weekly", "monthly", "yearly"];

/**
 * Constant-time string comparison to prevent timing side-channel attacks
 */
const timingSafeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Verify Razorpay subscription checkout signature:
 * HMAC_SHA256(razorpay_payment_id + "|" + razorpay_subscription_id, RAZORPAY_KEY_SECRET)
 */
const verifySubscriptionSignature = ({ paymentId, subscriptionId, signature, secret }) => {
  if (!paymentId || !subscriptionId || !signature || !secret) return false;
  const body = `${paymentId}|${subscriptionId}`;
  const expected = crypto.createHmac("sha256", secret).update(body).digest("hex");
  return timingSafeEqual(expected, signature);
};

/**
 * Convert Razorpay UNIX epoch seconds to JS Date (or null)
 */
const unixToDate = (ts) => {
  if (!ts || Number.isNaN(Number(ts))) return null;
  return new Date(Number(ts) * 1000);
};

/**
 * Normalize billingMode value safely
 */
const normalizeBillingMode = (mode, fallback = "one_time") => {
  if (typeof mode === "string" && VALID_BILLING_MODES.includes(mode.trim().toLowerCase())) {
    return mode.trim().toLowerCase();
  }
  return fallback;
};

/**
 * Normalize subscriptionConfig object against an existing config
 */
const normalizeSubscriptionConfig = (input = {}, existing = {}) => {
  const safeInput = input && typeof input === "object" ? input : {};
  const safeExisting = existing && typeof existing === "object" ? existing : {};

  const price =
    safeInput.price !== undefined && safeInput.price !== ""
      ? Math.max(0, Number(safeInput.price) || 0)
      : Math.max(0, Number(safeExisting.price) || 0);

  const rawPeriod = safeInput.period || safeExisting.period || "monthly";
  const period = VALID_PERIODS.includes(rawPeriod) ? rawPeriod : "monthly";

  const interval =
    safeInput.interval !== undefined && safeInput.interval !== ""
      ? Math.max(1, Math.floor(Number(safeInput.interval) || 1))
      : Math.max(1, Math.floor(Number(safeExisting.interval) || 1));

  const totalCycles =
    safeInput.totalCycles !== undefined && safeInput.totalCycles !== ""
      ? Math.min(120, Math.max(1, Math.floor(Number(safeInput.totalCycles) || 12)))
      : Math.min(120, Math.max(1, Math.floor(Number(safeExisting.totalCycles) || 12)));

  const label =
    safeInput.label !== undefined
      ? String(safeInput.label).trim() || "Monthly Auto-Pay"
      : safeExisting.label || "Monthly Auto-Pay";

  const labelKn =
    safeInput.labelKn !== undefined
      ? String(safeInput.labelKn).trim() || "ಮಾಸಿಕ ಚಂದಾದಾರಿಕೆ"
      : safeExisting.labelKn || "ಮಾಸಿಕ ಚಂದಾದಾರಿಕೆ";

  const razorpayPlanId =
    safeInput.razorpayPlanId !== undefined
      ? String(safeInput.razorpayPlanId).trim()
      : safeExisting.razorpayPlanId || "";

  return {
    price,
    period,
    interval,
    totalCycles,
    label,
    labelKn,
    razorpayPlanId
  };
};

/**
 * Ensure a Razorpay Plan exists for the given subscriptionConfig.
 * Because Razorpay Plans are immutable, a new Plan is created whenever
 * price, period, or interval changes (or if razorpayPlanId is absent).
 */
const ensureRazorpayPlan = async ({ existingConfig = {}, nextConfig = {}, itemName, itemDescription = "" }) => {
  const price = Number(nextConfig.price || 0);
  if (price <= 0) {
    return "";
  }

  const hasExistingPlan = Boolean(existingConfig?.razorpayPlanId);
  const unchanged =
    hasExistingPlan &&
    Number(existingConfig.price) === price &&
    (existingConfig.period || "monthly") === (nextConfig.period || "monthly") &&
    Number(existingConfig.interval || 1) === Number(nextConfig.interval || 1);

  if (unchanged) {
    return existingConfig.razorpayPlanId;
  }

  const amountInPaise = Math.round(price * 100);
  const plan = await razorpay.plans.create({
    period: nextConfig.period || "monthly",
    interval: Number(nextConfig.interval || 1),
    item: {
      name: String(itemName || "SHASH Studios Subscription").slice(0, 120),
      amount: amountInPaise,
      currency: "INR",
      description: String(
        itemDescription ||
          `${itemName || "SHASH Studios"} — ₹${price} every ${nextConfig.interval || 1} ${nextConfig.period || "monthly"}`
      ).slice(0, 250)
    }
  });

  return plan.id;
};

/**
 * Create a Razorpay Subscription for a customer
 */
const createRazorpaySubscription = async ({ planId, totalCount = 12, notes = {} }) => {
  return razorpay.subscriptions.create({
    plan_id: planId,
    total_count: Math.min(120, Math.max(1, Number(totalCount) || 12)),
    quantity: 1,
    customer_notify: 1,
    notes
  });
};

const fetchRazorpaySubscription = async (rzpSubId) => {
  return razorpay.subscriptions.fetch(rzpSubId);
};

const pauseRazorpaySubscription = async (rzpSubId) => {
  return razorpay.subscriptions.pause(rzpSubId, { pause_at: "now" });
};

const resumeRazorpaySubscription = async (rzpSubId) => {
  return razorpay.subscriptions.resume(rzpSubId, { resume_at: "now" });
};

const cancelRazorpaySubscription = async (rzpSubId, cancelAtCycleEnd = false) => {
  return razorpay.subscriptions.cancel(rzpSubId, Boolean(cancelAtCycleEnd));
};

/**
 * Sync Razorpay subscription entity fields onto our Mongoose Subscription doc
 */
const applyRazorpayEntityToDoc = (subDoc, entity) => {
  if (!subDoc || !entity) return subDoc;

  const validStatuses = [
    "created",
    "authenticated",
    "active",
    "pending",
    "halted",
    "paused",
    "cancelled",
    "completed"
  ];
  if (entity.status && validStatuses.includes(entity.status)) {
    subDoc.status = entity.status;
  }
  if (typeof entity.paid_count === "number") {
    subDoc.paidCount = Math.max(subDoc.paidCount || 0, entity.paid_count);
  }
  if (typeof entity.total_count === "number" && entity.total_count > 0) {
    subDoc.totalCycles = entity.total_count;
  }
  if (entity.current_start) {
    subDoc.currentStart = unixToDate(entity.current_start);
  }
  if (entity.current_end) {
    subDoc.currentEnd = unixToDate(entity.current_end);
  }
  if (entity.charge_at) {
    subDoc.nextChargeAt = unixToDate(entity.charge_at);
  }
  if (entity.short_url) {
    subDoc.shortUrl = entity.short_url;
  }
  if (entity.status === "paused" && !subDoc.pausedAt) {
    subDoc.pausedAt = new Date();
  } else if (entity.status === "active") {
    subDoc.pausedAt = null;
  }
  if (entity.status === "cancelled" && !subDoc.cancelledAt) {
    subDoc.cancelledAt = entity.ended_at ? unixToDate(entity.ended_at) : new Date();
  }

  return subDoc;
};

module.exports = {
  timingSafeEqual,
  verifySubscriptionSignature,
  unixToDate,
  normalizeBillingMode,
  normalizeSubscriptionConfig,
  ensureRazorpayPlan,
  createRazorpaySubscription,
  fetchRazorpaySubscription,
  pauseRazorpaySubscription,
  resumeRazorpaySubscription,
  cancelRazorpaySubscription,
  applyRazorpayEntityToDoc
};
