const env = require("../config/env");
const Subscription = require("../models/Subscription");
const Registration = require("../models/Registration");
const Batch = require("../models/Batch");
const Workshop = require("../models/Workshop");
const SpecialEvent = require("../models/SpecialEvent");
const ApiResponse = require("../utils/apiResponse");
const ApiError = require("../utils/apiError");
const {
  verifySubscriptionSignature,
  ensureRazorpayPlan,
  createRazorpaySubscription,
  fetchRazorpaySubscription,
  pauseRazorpaySubscription,
  resumeRazorpaySubscription,
  cancelRazorpaySubscription,
  applyRazorpayEntityToDoc
} = require("../services/razorpaySubscriptionService");

/**
 * Helper: Resolve WhatsApp group link and decrement/increment capacity once upon activation
 */
const finalizeRegistrationOnSubscriptionActive = async (reg, paymentId = "") => {
  const isAlreadyCompleted = reg.paymentStatus === "completed";

  reg.paymentStatus = "completed";
  reg.paymentMethod = "razorpay";
  if (paymentId) {
    reg.razorpayPaymentId = paymentId;
  }
  await reg.save();

  let unlockedWhatsappGroupLink = "";

  if (reg.registrationType === "special_event" && reg.specialEventId) {
    if (!isAlreadyCompleted) {
      const updatedEvent = await SpecialEvent.findByIdAndUpdate(
        reg.specialEventId,
        { $inc: { enrolledCount: 1 } },
        { new: true }
      );
      if (
        updatedEvent &&
        updatedEvent.enrolledCount >= updatedEvent.capacity &&
        updatedEvent.status === "open"
      ) {
        updatedEvent.status = "full";
        await updatedEvent.save();
      }
      unlockedWhatsappGroupLink = updatedEvent?.whatsappGroupLink || "";
    } else {
      const ev = await SpecialEvent.findById(reg.specialEventId).select("whatsappGroupLink");
      unlockedWhatsappGroupLink = ev?.whatsappGroupLink || "";
    }
  } else {
    if (!isAlreadyCompleted) {
      await Workshop.findOneAndUpdate(
        { slug: reg.workshopId, spotsLeft: { $gt: 0 } },
        { $inc: { spotsLeft: -1 } }
      );
    }

    const workshopDoc = await Workshop.findOne({ slug: reg.workshopId }).select(
      "_id whatsappGroupLink"
    );
    let batchDoc = null;
    if (reg.batchId) {
      batchDoc = await Batch.findById(reg.batchId).select("whatsappGroupLink");
    }
    if (!batchDoc && workshopDoc) {
      batchDoc = await Batch.findOne({
        workshopId: workshopDoc._id,
        slotTime: reg.slot
      }).select("whatsappGroupLink");
    }
    unlockedWhatsappGroupLink =
      batchDoc?.whatsappGroupLink || workshopDoc?.whatsappGroupLink || "";
  }

  return unlockedWhatsappGroupLink;
};

/**
 * @desc    Create a Razorpay Subscription bound to an existing Registration (bookingId)
 * @route   POST /api/v1/subscriptions/create
 * @access  Public
 */
const createSubscription = async (req, res, next) => {
  try {
    const { bookingId, type = "workshop" } = req.body;
    const normalizedBookingId = String(bookingId || "").trim().toUpperCase();

    if (!normalizedBookingId) {
      return next(ApiError.badRequest("bookingId is required to create a subscription."));
    }

    const reg = await Registration.findOne({ bookingId: normalizedBookingId });
    if (!reg) {
      return next(ApiError.notFound(`Registration record not found for booking: ${normalizedBookingId}`));
    }

    if (reg.paymentStatus === "completed") {
      return next(ApiError.badRequest("This registration has already been completed."));
    }

    if (reg.billingType !== "subscription") {
      return next(ApiError.badRequest("This registration is not configured for subscription billing."));
    }

    let targetType = "batch";
    let targetDoc = null;
    let itemTitle = reg.workshopTitle;

    if (type === "special_event" || reg.registrationType === "special_event") {
      targetType = "special_event";
      if (!reg.specialEventId) {
        return next(ApiError.badRequest("Registration is not bound to a special event."));
      }
      targetDoc = await SpecialEvent.findById(reg.specialEventId);
      if (
        !targetDoc ||
        !targetDoc.isActive ||
        targetDoc.status === "cancelled" ||
        targetDoc.status === "completed"
      ) {
        return next(ApiError.notFound("This special event is no longer open for subscription."));
      }
      const paidCount = await Registration.countDocuments({
        specialEventId: targetDoc._id,
        paymentStatus: "completed"
      });
      if (targetDoc.status === "full" || paidCount >= (targetDoc.capacity || 50)) {
        return next(ApiError.badRequest("This special event batch is currently full."));
      }
      itemTitle = targetDoc.eventDateLabel
        ? `${targetDoc.title} · ${targetDoc.eventDateLabel}`
        : targetDoc.title;
    } else {
      targetType = "batch";
      if (reg.batchId) {
        targetDoc = await Batch.findById(reg.batchId);
      }
      if (!targetDoc) {
        const workshop = await Workshop.findOne({ slug: reg.workshopId }).select("_id");
        if (workshop) {
          targetDoc = await Batch.findOne({
            workshopId: workshop._id,
            slotTime: reg.slot
          });
        }
      }
      if (!targetDoc) {
        return next(ApiError.notFound("Associated batch not found for this subscription."));
      }
      itemTitle = `${reg.workshopTitle} (${targetDoc.slotTime})`;
    }

    if (targetDoc.billingMode === "one_time") {
      return next(ApiError.badRequest("Subscription billing is not enabled for this batch."));
    }

    const cfg = targetDoc.subscriptionConfig || {};
    const cyclePrice = Number(cfg.price || 0);
    if (cyclePrice <= 0) {
      return next(ApiError.badRequest("Subscription price is not configured for this batch."));
    }

    // Lazily create/ensure Razorpay Plan if not yet synced
    let planId = cfg.razorpayPlanId;
    if (!planId) {
      planId = await ensureRazorpayPlan({
        existingConfig: cfg,
        nextConfig: cfg,
        itemName: itemTitle,
        itemDescription: `${itemTitle} — ₹${cyclePrice}/${cfg.period || "monthly"}`
      });
      targetDoc.subscriptionConfig.razorpayPlanId = planId;
      await targetDoc.save();
    }

    const totalCycles = Math.min(120, Math.max(1, Number(cfg.totalCycles) || 12));

    // Reuse an existing 'created' subscription for the same bookingId if student retried checkout
    if (reg.subscriptionId) {
      const existingSub = await Subscription.findById(reg.subscriptionId);
      if (existingSub && existingSub.status === "created" && existingSub.razorpayPlanId === planId) {
        return ApiResponse.success(
          res,
          {
            subscriptionId: existingSub.razorpaySubscriptionId,
            subscriptionCode: existingSub.subscriptionCode,
            key: env.RAZORPAY_KEY_ID,
            amount: existingSub.amount,
            currency: existingSub.currency,
            period: existingSub.period,
            interval: existingSub.interval,
            totalCycles: existingSub.totalCycles
          },
          "Razorpay subscription ready"
        );
      }
    }

    const rzpSub = await createRazorpaySubscription({
      planId,
      totalCount: totalCycles,
      notes: {
        bookingId: reg.bookingId,
        targetType,
        itemTitle: itemTitle.slice(0, 120),
        studentName: reg.fullName.slice(0, 80),
        whatsapp: reg.whatsapp
      }
    });

    const subscription = await Subscription.create({
      registrationId: reg._id,
      bookingId: reg.bookingId,
      fullName: reg.fullName,
      whatsapp: reg.whatsapp,
      email: reg.email,
      targetType,
      batchId: targetType === "batch" ? targetDoc._id : null,
      workshopId: targetType === "batch" ? reg.workshopId : "",
      specialEventId: targetType === "special_event" ? targetDoc._id : null,
      itemTitle,
      slot: reg.slot,
      razorpayPlanId: planId,
      razorpaySubscriptionId: rzpSub.id,
      shortUrl: rzpSub.short_url || "",
      amount: cyclePrice,
      currency: "INR",
      period: cfg.period || "monthly",
      interval: Number(cfg.interval || 1),
      totalCycles,
      paidCount: 0,
      status: rzpSub.status || "created"
    });

    reg.amount = cyclePrice;
    reg.subscriptionId = subscription._id;
    reg.razorpaySubscriptionId = rzpSub.id;
    await reg.save();

    return ApiResponse.success(
      res,
      {
        subscriptionId: rzpSub.id,
        subscriptionCode: subscription.subscriptionCode,
        key: env.RAZORPAY_KEY_ID,
        amount: subscription.amount,
        currency: subscription.currency,
        period: subscription.period,
        interval: subscription.interval,
        totalCycles: subscription.totalCycles
      },
      "Razorpay subscription created successfully"
    );
  } catch (error) {
    console.error("Razorpay create-subscription error:", error);
    return next(
      ApiError.internal(
        error?.error?.description ||
          "Failed to create subscription. Please verify Razorpay Subscriptions is enabled."
      )
    );
  }
};

/**
 * @desc    Verify Razorpay subscription checkout signature & activate booking
 * @route   POST /api/v1/subscriptions/verify
 * @access  Public
 */
const verifySubscription = async (req, res, next) => {
  try {
    const {
      razorpay_payment_id,
      razorpay_subscription_id,
      razorpay_signature,
      bookingId
    } = req.body;

    if (!razorpay_payment_id || !razorpay_subscription_id || !razorpay_signature) {
      return next(ApiError.badRequest("Missing Razorpay subscription verification parameters."));
    }

    if (!bookingId) {
      return next(ApiError.badRequest("bookingId is required to verify subscription."));
    }

    if (!env.RAZORPAY_KEY_SECRET) {
      return next(ApiError.internal("Payment gateway secret is not configured on server."));
    }

    const normalizedBookingId = String(bookingId).trim().toUpperCase();

    // 1. Constant-time HMAC-SHA256 verification (payment_id | subscription_id)
    const isAuthentic = verifySubscriptionSignature({
      paymentId: razorpay_payment_id,
      subscriptionId: razorpay_subscription_id,
      signature: razorpay_signature,
      secret: env.RAZORPAY_KEY_SECRET
    });

    if (!isAuthentic) {
      return next(ApiError.badRequest("Subscription verification failed. Signature mismatch."));
    }

    // 2. Replay protection
    const claimedElsewhere = await Registration.findOne({
      razorpayPaymentId: razorpay_payment_id,
      bookingId: { $ne: normalizedBookingId }
    });
    if (claimedElsewhere) {
      return next(ApiError.badRequest("This payment ID has already been claimed by another booking."));
    }

    const reg = await Registration.findOne({ bookingId: normalizedBookingId });
    if (!reg) {
      return next(ApiError.notFound(`Registration record not found for booking: ${normalizedBookingId}`));
    }

    if (!reg.razorpaySubscriptionId || reg.razorpaySubscriptionId !== razorpay_subscription_id) {
      return next(ApiError.badRequest("Subscription ID does not match this registration booking."));
    }

    const sub = await Subscription.findOne({ razorpaySubscriptionId: razorpay_subscription_id });
    if (!sub) {
      return next(ApiError.notFound("Subscription record not found."));
    }

    // 3. Fetch live subscription from Razorpay (fail-closed)
    let rzpSub = null;
    try {
      rzpSub = await fetchRazorpaySubscription(razorpay_subscription_id);
    } catch (fetchErr) {
      console.error("Failed to fetch subscription from Razorpay:", fetchErr.message);
      return next(
        ApiError.internal("Unable to verify subscription with payment gateway. Please try again.")
      );
    }

    if (!rzpSub || rzpSub.id !== razorpay_subscription_id) {
      return next(ApiError.badRequest("Invalid subscription returned from payment gateway."));
    }

    // 4. Sync subscription state & append initial payment idempotently
    applyRazorpayEntityToDoc(sub, rzpSub);
    if (sub.status === "created") {
      sub.status = "active";
    }

    const alreadyRecorded = sub.billingHistory.some(
      (h) => h.razorpayPaymentId === razorpay_payment_id
    );
    if (!alreadyRecorded) {
      sub.billingHistory.push({
        razorpayPaymentId: razorpay_payment_id,
        amount: sub.amount,
        currency: sub.currency || "INR",
        status: "captured",
        paidAt: new Date()
      });
      sub.paidCount = Math.max(sub.paidCount || 0, sub.billingHistory.length);
    }
    await sub.save();

    // 5. Finalize Registration & unlock WhatsApp group link
    reg.razorpaySignature = razorpay_signature;
    const unlockedWhatsappGroupLink = await finalizeRegistrationOnSubscriptionActive(
      reg,
      razorpay_payment_id
    );

    return ApiResponse.success(
      res,
      {
        verified: true,
        bookingId: reg.bookingId,
        subscriptionCode: sub.subscriptionCode,
        razorpaySubscriptionId: sub.razorpaySubscriptionId,
        subscriptionStatus: sub.status,
        paymentStatus: reg.paymentStatus,
        amount: sub.amount,
        period: sub.period,
        interval: sub.interval,
        totalCycles: sub.totalCycles,
        paidCount: sub.paidCount,
        nextChargeAt: sub.nextChargeAt,
        ...(unlockedWhatsappGroupLink ? { whatsappGroupLink: unlockedWhatsappGroupLink } : {})
      },
      "Subscription verified and activated successfully!"
    );
  } catch (error) {
    console.error("Subscription verification error:", error);
    return next(ApiError.internal("Subscription verification failed. Please contact support."));
  }
};

/**
 * @desc    List all subscriptions with filters & KPI stats (Admin)
 * @route   GET /api/v1/subscriptions
 * @access  Private (Admin)
 */
const getSubscriptions = async (req, res, next) => {
  try {
    const { status, targetType, search, page = 1, limit = 50 } = req.query;
    const query = {};

    if (status && status !== "all") {
      query.status = status;
    }
    if (targetType && targetType !== "all") {
      query.targetType = targetType;
    }
    if (search) {
      query.$or = [
        { fullName: { $regex: search, $options: "i" } },
        { whatsapp: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { bookingId: { $regex: search, $options: "i" } },
        { subscriptionCode: { $regex: search, $options: "i" } },
        { itemTitle: { $regex: search, $options: "i" } },
        { razorpaySubscriptionId: { $regex: search, $options: "i" } }
      ];
    }

    const [total, subscriptions, allSubs] = await Promise.all([
      Subscription.countDocuments(query),
      Subscription.find(query)
        .sort({ createdAt: -1 })
        .skip((Number(page) - 1) * Number(limit))
        .limit(Number(limit)),
      Subscription.find({}).select("status amount period interval billingHistory paidCount")
    ]);

    let activeCount = 0;
    let pausedCount = 0;
    let haltedCount = 0;
    let cancelledCount = 0;
    let mrr = 0;
    let totalCollected = 0;

    for (const s of allSubs) {
      if (s.status === "active" || s.status === "authenticated") {
        activeCount += 1;
        // Normalize MRR across weekly/monthly/yearly
        const interval = Math.max(1, s.interval || 1);
        if (s.period === "weekly") {
          mrr += Math.round((s.amount * 4.33) / interval);
        } else if (s.period === "yearly") {
          mrr += Math.round(s.amount / (12 * interval));
        } else {
          mrr += Math.round(s.amount / interval);
        }
      } else if (s.status === "paused") {
        pausedCount += 1;
      } else if (s.status === "halted" || s.status === "pending") {
        haltedCount += 1;
      } else if (s.status === "cancelled") {
        cancelledCount += 1;
      }

      if (Array.isArray(s.billingHistory) && s.billingHistory.length > 0) {
        for (const h of s.billingHistory) {
          if (h.status === "captured") {
            totalCollected += Number(h.amount || 0);
          }
        }
      } else if (s.paidCount > 0) {
        totalCollected += s.paidCount * Number(s.amount || 0);
      }
    }

    return ApiResponse.success(
      res,
      {
        subscriptions,
        stats: {
          totalSubscriptions: allSubs.length,
          activeCount,
          pausedCount,
          haltedCount,
          cancelledCount,
          mrr,
          totalCollected
        },
        pagination: {
          total,
          page: Number(page),
          pages: Math.ceil(total / Number(limit))
        }
      },
      "Subscriptions retrieved successfully"
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get single subscription details (Admin)
 * @route   GET /api/v1/subscriptions/:id
 * @access  Private (Admin)
 */
const getSubscriptionById = async (req, res, next) => {
  try {
    const sub = await Subscription.findById(req.params.id)
      .populate("batchId", "batchCode title slotTime")
      .populate("specialEventId", "title eventDateLabel timingSlot");

    if (!sub) {
      return next(ApiError.notFound("Subscription not found"));
    }

    return ApiResponse.success(res, sub, "Subscription details retrieved");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Pause an active subscription (Admin)
 * @route   POST /api/v1/subscriptions/:id/pause
 * @access  Private (Admin)
 */
const pauseSubscription = async (req, res, next) => {
  try {
    const sub = await Subscription.findById(req.params.id);
    if (!sub) return next(ApiError.notFound("Subscription not found"));

    const rzpSub = await pauseRazorpaySubscription(sub.razorpaySubscriptionId);
    applyRazorpayEntityToDoc(sub, rzpSub);
    sub.status = "paused";
    sub.pausedAt = new Date();
    await sub.save();

    return ApiResponse.success(res, sub, "Subscription paused successfully");
  } catch (error) {
    console.error("Pause subscription error:", error);
    return next(
      ApiError.badRequest(error?.error?.description || "Unable to pause subscription on Razorpay.")
    );
  }
};

/**
 * @desc    Resume a paused subscription (Admin)
 * @route   POST /api/v1/subscriptions/:id/resume
 * @access  Private (Admin)
 */
const resumeSubscription = async (req, res, next) => {
  try {
    const sub = await Subscription.findById(req.params.id);
    if (!sub) return next(ApiError.notFound("Subscription not found"));

    const rzpSub = await resumeRazorpaySubscription(sub.razorpaySubscriptionId);
    applyRazorpayEntityToDoc(sub, rzpSub);
    sub.status = "active";
    sub.pausedAt = null;
    await sub.save();

    return ApiResponse.success(res, sub, "Subscription resumed successfully");
  } catch (error) {
    console.error("Resume subscription error:", error);
    return next(
      ApiError.badRequest(error?.error?.description || "Unable to resume subscription on Razorpay.")
    );
  }
};

/**
 * @desc    Cancel a subscription immediately or at cycle end (Admin)
 * @route   POST /api/v1/subscriptions/:id/cancel
 * @access  Private (Admin)
 */
const cancelSubscription = async (req, res, next) => {
  try {
    const { cancelAtCycleEnd = false } = req.body || {};
    const sub = await Subscription.findById(req.params.id);
    if (!sub) return next(ApiError.notFound("Subscription not found"));

    const rzpSub = await cancelRazorpaySubscription(
      sub.razorpaySubscriptionId,
      Boolean(cancelAtCycleEnd)
    );
    applyRazorpayEntityToDoc(sub, rzpSub);
    sub.cancelAtCycleEnd = Boolean(cancelAtCycleEnd);
    if (!cancelAtCycleEnd) {
      sub.status = "cancelled";
      sub.cancelledAt = new Date();
    }
    await sub.save();

    return ApiResponse.success(
      res,
      sub,
      cancelAtCycleEnd
        ? "Subscription scheduled to cancel at the end of the current billing cycle"
        : "Subscription cancelled immediately"
    );
  } catch (error) {
    console.error("Cancel subscription error:", error);
    return next(
      ApiError.badRequest(error?.error?.description || "Unable to cancel subscription on Razorpay.")
    );
  }
};

/**
 * @desc    Manually sync subscription status from Razorpay (Admin)
 * @route   POST /api/v1/subscriptions/:id/sync
 * @access  Private (Admin)
 */
const syncSubscription = async (req, res, next) => {
  try {
    const sub = await Subscription.findById(req.params.id);
    if (!sub) return next(ApiError.notFound("Subscription not found"));

    const rzpSub = await fetchRazorpaySubscription(sub.razorpaySubscriptionId);
    applyRazorpayEntityToDoc(sub, rzpSub);
    await sub.save();

    if (sub.status === "active") {
      const reg = await Registration.findById(sub.registrationId);
      if (reg && reg.paymentStatus !== "completed") {
        await finalizeRegistrationOnSubscriptionActive(reg);
      }
    }

    return ApiResponse.success(res, sub, "Subscription synced with Razorpay");
  } catch (error) {
    console.error("Sync subscription error:", error);
    return next(
      ApiError.badRequest(error?.error?.description || "Failed to sync subscription from Razorpay.")
    );
  }
};

module.exports = {
  createSubscription,
  verifySubscription,
  getSubscriptions,
  getSubscriptionById,
  pauseSubscription,
  resumeSubscription,
  cancelSubscription,
  syncSubscription,
  finalizeRegistrationOnSubscriptionActive
};
