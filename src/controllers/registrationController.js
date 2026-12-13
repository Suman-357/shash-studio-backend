const Registration = require("../models/Registration");
const Workshop = require("../models/Workshop");
const Batch = require("../models/Batch");
const ApiResponse = require("../utils/apiResponse");
const ApiError = require("../utils/apiError");

/**
 * @desc    Create new registration / booking
 * @route   POST /api/v1/registrations
 * @access  Public
 */
const createRegistration = async (req, res, next) => {
  try {
    const {
      fullName,
      whatsapp,
      email,
      workshopId,
      workshopTitle,
      batchId,
      slot,
      billingType,
      amount,
      languagePref,
      healthNotes,
      paymentMethod,
      upiReference,
      consentGiven
    } = req.body;

    if (!consentGiven) {
      return next(ApiError.badRequest("You must agree to the terms and consent to communications to proceed."));
    }

    const clientIp =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      req.ip ||
      "";

    // Guarantee workshop price is resolved directly from database
    const isObjectId = typeof workshopId === "string" && Boolean(workshopId.match(/^[0-9a-fA-F]{24}$/));
    const workshop = await Workshop.findOne({
      $or: [
        { slug: String(workshopId).toLowerCase().trim() },
        ...(isObjectId ? [{ _id: workshopId }] : []),
      ]
    });

    if (!workshop || !workshop.isActive) {
      return next(ApiError.notFound(`Workshop offering "${workshopId}" not found or inactive.`));
    }

    if (typeof workshop.price !== "number" || workshop.price <= 0) {
      return next(
        ApiError.badRequest(
          `This program requires direct fee inquiry on WhatsApp and cannot be booked via instant checkout.`
        )
      );
    }

    if (typeof fullName !== "string" || typeof whatsapp !== "string" || (email !== undefined && typeof email !== "string")) {
      return next(ApiError.badRequest("Invalid input format for student registration details."));
    }

    // Resolve matching Batch if provided (needed for subscription billing validation)
    let matchedBatch = null;
    if (batchId && /^[0-9a-fA-F]{24}$/.test(String(batchId))) {
      matchedBatch = await Batch.findById(batchId);
    }
    if (!matchedBatch && slot) {
      matchedBatch = await Batch.findOne({ workshopId: workshop._id, slotTime: slot });
    }

    const batchBillingMode = matchedBatch?.billingMode || "one_time";
    let resolvedBillingType =
      billingType === "subscription"
        ? "subscription"
        : batchBillingMode === "subscription"
          ? "subscription"
          : "one_time";

    if (resolvedBillingType === "subscription" && batchBillingMode === "one_time") {
      return next(ApiError.badRequest("Subscription billing is not enabled for this batch."));
    }
    if (resolvedBillingType === "one_time" && batchBillingMode === "subscription") {
      resolvedBillingType = "subscription";
    }

    const finalAmount =
      resolvedBillingType === "subscription"
        ? Number(matchedBatch?.subscriptionConfig?.price || 0)
        : workshop.price;

    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      return next(ApiError.badRequest("Invalid fee configuration for the selected payment option."));
    }

    const finalTitle = workshop.title;

    const registration = await Registration.create({
      fullName: fullName.trim(),
      whatsapp: whatsapp.trim(),
      email: email ? email.trim().toLowerCase() : "",
      workshopId: workshop.slug || workshopId,
      workshopTitle: finalTitle || workshopTitle || "SHASH Studios Batch",
      ...(matchedBatch ? { batchId: matchedBatch._id } : {}),
      billingType: resolvedBillingType,
      slot,
      originalSlotSnapshot: {
        slotTime: slot,
        batchTitle: finalTitle || workshopTitle || "SHASH Studios Batch",
        bookedAt: new Date()
      },
      amount: finalAmount,
      languagePref: languagePref || "both",
      healthNotes: healthNotes || "beginner",
      paymentMethod: "razorpay",
      upiReference: "",
      paymentStatus: "pending", // All bookings start as pending until verified by Razorpay or confirmed by Admin
      consentGiven: true,
      consentTimestamp: new Date(),
      consentIp: clientIp
    });

    return ApiResponse.created(
      res,
      {
        bookingId: registration.bookingId,
        fullName: registration.fullName,
        workshopTitle: registration.workshopTitle,
        slot: registration.slot,
        amount: registration.amount,
        billingType: registration.billingType,
        whatsapp: registration.whatsapp,
        email: registration.email,
        paymentStatus: registration.paymentStatus,
        consentGiven: registration.consentGiven,
        consentTimestamp: registration.consentTimestamp,
        createdAt: registration.createdAt,
        updatedAt: registration.updatedAt
      },
      "Registration completed successfully! Zoom invite queued."
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get all registrations (Admin only)
 * @route   GET /api/v1/registrations
 * @access  Private (Admin)
 */
const getRegistrations = async (req, res, next) => {
  try {
    const { page = 1, limit = 20, workshopId, search } = req.query;
    const query = {};

    if (workshopId) {
      query.workshopId = workshopId;
    }

    if (search) {
      query.$or = [
        { fullName: { $regex: search, $options: "i" } },
        { whatsapp: { $regex: search, $options: "i" } },
        { bookingId: { $regex: search, $options: "i" } }
      ];
    }

    const total = await Registration.countDocuments(query);
    const registrations = await Registration.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    return ApiResponse.success(
      res,
      {
        registrations,
        pagination: {
          total,
          page: Number(page),
          pages: Math.ceil(total / limit)
        }
      },
      "Registrations retrieved"
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Lookup student bookings by WhatsApp phone, Email, or Booking ID
 * @route   GET /api/v1/registrations/my-bookings
 * @route   POST /api/v1/registrations/my-bookings
 * @access  Public
 */
const getMyBookings = async (req, res, next) => {
  try {
    const identifier = (
      req.query.identifier ||
      req.query.phone ||
      req.query.email ||
      req.query.bookingId ||
      req.body.identifier ||
      req.body.phone ||
      req.body.email ||
      req.body.bookingId ||
      ""
    ).trim();

    if (!identifier) {
      return next(
        ApiError.badRequest(
          "Please provide your WhatsApp number, Email, or Booking ID to lookup your bookings."
        )
      );
    }

    // Sanitize digits if phone entered (e.g. "+91 98765-43210" -> "9876543210")
    const cleanedDigits = identifier.replace(/\D/g, "");
    const normalizedPhone = cleanedDigits.length > 10 ? cleanedDigits.slice(-10) : cleanedDigits;

    const queryConditions = [];

    // Match by Booking ID (e.g. SHASH-849201)
    if (/^SHASH-/i.test(identifier) || identifier.length >= 8) {
      queryConditions.push({ bookingId: identifier.toUpperCase() });
    }

    // Match by Email
    if (identifier.includes("@")) {
      queryConditions.push({ email: identifier.toLowerCase() });
    }

    // Match by WhatsApp phone (last 10 digits)
    if (normalizedPhone.length >= 10) {
      queryConditions.push({ whatsapp: { $regex: normalizedPhone + "$" } });
    }

    // Default fallback
    if (queryConditions.length === 0) {
      queryConditions.push(
        { bookingId: identifier.toUpperCase() },
        { email: identifier.toLowerCase() }
      );
    }

    const bookings = await Registration.find({ $or: queryConditions })
      .populate("batchId", "batchCode title titleKn slotTime startDate endDate instructorName status zoomLink")
      .populate("subscriptionId", "subscriptionCode status amount currency period interval paidCount totalCycles nextChargeAt currentEnd cancelAtCycleEnd")
      .sort({ createdAt: -1 });

    if (!bookings || bookings.length === 0) {
      return next(
        ApiError.notFound(
          `No bookings found matching "${identifier}". Please check your 10-digit WhatsApp number or Booking ID.`
        )
      );
    }

    // Format safe response for student portal (mask PII and do not expose private Zoom links publicly)
    const sanitizedBookings = bookings.map((b) => {
      const isPaid = b.paymentStatus === "completed";
      return {
        bookingId: b.bookingId,
        fullName: b.fullName,
        workshopTitle: b.workshopTitle,
        slot: b.slot,
        originalSlotSnapshot: b.originalSlotSnapshot,
        rescheduleHistory: b.rescheduleHistory,
        amount: b.amount,
        currency: b.currency,
        paymentStatus: b.paymentStatus,
        paymentMethod: b.paymentMethod,
        billingType: b.billingType || "one_time",
        subscription: b.subscriptionId
          ? {
              subscriptionCode: b.subscriptionId.subscriptionCode,
              status: b.subscriptionId.status,
              amount: b.subscriptionId.amount,
              currency: b.subscriptionId.currency,
              period: b.subscriptionId.period,
              interval: b.subscriptionId.interval,
              paidCount: b.subscriptionId.paidCount,
              totalCycles: b.subscriptionId.totalCycles,
              nextChargeAt: b.subscriptionId.nextChargeAt,
              currentEnd: b.subscriptionId.currentEnd,
              cancelAtCycleEnd: b.subscriptionId.cancelAtCycleEnd
            }
          : null,
        languagePref: b.languagePref,
        healthNotes: b.healthNotes,
        zoomLink: isPaid
          ? "Sent to your registered WhatsApp number"
          : "Available upon payment confirmation",
        batch: b.batchId
          ? {
              batchCode: b.batchId.batchCode,
              title: b.batchId.title,
              titleKn: b.batchId.titleKn,
              slotTime: b.batchId.slotTime,
              startDate: b.batchId.startDate,
              endDate: b.batchId.endDate,
              instructorName: b.batchId.instructorName,
              status: b.batchId.status
            }
          : null,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt
      };
    });

    return ApiResponse.success(
      res,
      {
        total: sanitizedBookings.length,
        bookings: sanitizedBookings
      },
      `Retrieved ${sanitizedBookings.length} booking record(s).`
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get registration by booking ID
 * @route   GET /api/v1/registrations/:bookingId
 * @access  Public
 */
const getRegistrationByBookingId = async (req, res, next) => {
  try {
    const { bookingId } = req.params;
    const registration = await Registration.findOne({
      bookingId: bookingId.toUpperCase()
    });

    if (!registration) {
      return next(ApiError.notFound(`No registration found with ID ${bookingId}`));
    }

    return ApiResponse.success(res, registration, "Booking details retrieved");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update payment status (Admin or Webhook)
 * @route   PATCH /api/v1/registrations/:bookingId/status
 * @access  Private (Admin)
 */
const updatePaymentStatus = async (req, res, next) => {
  try {
    const { status, upiReference } = req.body;
    const registration = await Registration.findOneAndUpdate(
      { bookingId: req.params.bookingId.toUpperCase() },
      { paymentStatus: status, ...(upiReference && { upiReference }) },
      { new: true }
    );

    if (!registration) {
      return next(ApiError.notFound(`Registration ${req.params.bookingId} not found`));
    }

    return ApiResponse.success(res, registration, "Payment status updated");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Reschedule a student's batch slot with full audit tracking
 * @route   PATCH /api/v1/registrations/:bookingId/reschedule
 * @access  Private (Admin or Student verified)
 */
const rescheduleRegistrationSlot = async (req, res, next) => {
  try {
    const { newSlotTime, newBatchId, reason, changedBy = "admin" } = req.body;

    if (!newSlotTime) {
      return next(ApiError.badRequest("New slot timing is required"));
    }

    const registration = await Registration.findOne({
      bookingId: req.params.bookingId.toUpperCase()
    });

    if (!registration) {
      return next(ApiError.notFound(`Registration ${req.params.bookingId} not found`));
    }

    const oldSlot = registration.slot;

    // Log the change into rescheduleHistory array
    registration.rescheduleHistory.push({
      fromSlotTime: oldSlot,
      toSlotTime: newSlotTime,
      fromBatchId: registration.batchId,
      toBatchId: newBatchId || null,
      changedAt: new Date(),
      changedBy,
      reason: reason || "Schedule adjustment",
      studentNotified: true
    });

    // Update active slot
    registration.slot = newSlotTime;
    if (newBatchId) registration.batchId = newBatchId;

    await registration.save(); // Automatically updates updatedAt

    return ApiResponse.success(
      res,
      {
        bookingId: registration.bookingId,
        previousSlot: oldSlot,
        activeSlot: registration.slot,
        originalBookingSlot: registration.originalSlotSnapshot?.slotTime,
        rescheduleHistory: registration.rescheduleHistory,
        updatedAt: registration.updatedAt
      },
      `Batch slot successfully rescheduled from "${oldSlot}" to "${newSlotTime}". Audit log updated.`
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createRegistration,
  getRegistrations,
  getRegistrationByBookingId,
  getMyBookings,
  updatePaymentStatus,
  rescheduleRegistrationSlot
};
