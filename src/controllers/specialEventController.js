const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const SpecialEvent = require("../models/SpecialEvent");
const Registration = require("../models/Registration");
const ApiResponse = require("../utils/apiResponse");
const ApiError = require("../utils/apiError");
const {
  normalizeBillingMode,
  normalizeSubscriptionConfig,
  ensureRazorpayPlan
} = require("../services/razorpaySubscriptionService");

/**
 * Check whether the incoming request carries a valid Admin JWT
 */
const isAdminRequest = (req) => {
  if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
    try {
      jwt.verify(req.headers.authorization.split(" ")[1], env.JWT_SECRET);
      return true;
    } catch (_err) {
      return false;
    }
  }
  return false;
};

const DEFAULT_ALT_ACCESS_OPTIONS = [
  {
    platform: "youtube",
    label: "YouTube Membership",
    price: 179,
    url: "https://www.youtube.com/@sushiidays",
    note: "Join via @sushiidays YouTube Channel Membership"
  },
  {
    platform: "instagram",
    label: "Instagram Subscribers",
    price: 45,
    url: "https://www.instagram.com/sushiidays/",
    note: "Join via @sushiidays Instagram Subscription"
  }
];

/**
 * Seed default flagship Special Event if the collection is completely empty,
 * and upgrade initial placeholder pricing if untouched.
 */
const ensureDefaultSpecialEvent = async () => {
  const count = await SpecialEvent.countDocuments();
  if (count === 0) {
    await SpecialEvent.create({
      slug: "21-days-yoga-challenge-nov-30",
      title: "21 Days Yoga Challenge",
      titleKn: "21 ದಿನಗಳ ಯೋಗ ಚಾಲೆಂಜ್",
      badge: "SPECIAL BATCH · 30TH NOVEMBER",
      badgeKn: "ವಿಶೇಷ ಬ್ಯಾಚ್ · ನವೆಂಬರ್ 30",
      eventDateLabel: "30th November",
      startDate: new Date("2026-11-30T00:30:00.000Z"),
      endDate: new Date("2026-12-20T01:30:00.000Z"),
      duration: "21 Days · 60 Mins Daily",
      ageLimit: "14 years & above",
      accessLabel: "Zoom Live",
      altAccessOptions: DEFAULT_ALT_ACCESS_OPTIONS,
      timingSlot: "4:30 – 5:30 AM IST",
      slots: ["4:30 – 5:30 AM IST"],
      price: 699,
      memberPrice: 0,
      paymentNote: "This 21 days batch is one time payment for whole 21 days (Zoom live class + access to WhatsApp group)",
      originalPrice: 999,
      capacity: 50,
      enrolledCount: 0,
      description:
        "Transform your daily routine with our flagship 21 Days Yoga Challenge starting 30th November. Build strength, flexibility, mindful breathing, and lasting consistency live on Zoom with Sushii in Kannada & English.",
      descriptionKn:
        "ನವೆಂಬರ್ 30 ರಿಂದ ಆರಂಭವಾಗುವ ನಮ್ಮ ವಿಶೇಷ 21 ದಿನಗಳ ಯೋಗ ಚಾಲೆಂಜ್ ಮೂಲಕ ನಿಮ್ಮ ದೈನಂದಿನ ಆರೋಗ್ಯವನ್ನು ರೂಪಿಸಿಕೊಳ್ಳಿ. ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಜೂಮ್ ಮೂಲಕ ನೇರ ತರಗತಿಗಳು.",
      highlights: [
        "21 Days Interactive Zoom Live Sessions with Sushii",
        "Age Limit: 14 Years & Above",
        "Bilingual Instruction in Kannada & English",
        "24-Hour Class Replays & WhatsApp Community"
      ],
      instructorName: "Sushii",
      image: "challenge-21",
      zoomLink: "",
      status: "open",
      isFeatured: true,
      isActive: true
    });
    return;
  }

  // One-time upgrade for the untouched initial seed record (499 -> 699 Zoom Live + 14+ age limit + YT/IG tiers)
  await SpecialEvent.updateOne(
    {
      slug: "21-days-yoga-challenge-nov-30",
      price: 499,
      $or: [{ ageLimit: { $exists: false } }, { ageLimit: "" }]
    },
    {
      $set: {
        price: 699,
        ageLimit: "14 years & above",
        accessLabel: "Zoom Live",
        altAccessOptions: DEFAULT_ALT_ACCESS_OPTIONS,
        highlights: [
          "21 Days Interactive Zoom Live Sessions with Sushii",
          "Age Limit: 14 Years & Above",
          "Bilingual Instruction in Kannada & English",
          "24-Hour Class Replays & WhatsApp Community"
        ]
      }
    }
  );
};

/**
 * Helper to generate URL-friendly unique slug
 */
const generateSlug = (title, dateLabel = "") => {
  const base = `${title} ${dateLabel}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || `special-event-${Date.now()}`;
};

/**
 * @desc    Get all special events (Public: active open/upcoming; Admin: all with zoomLink & stats)
 * @route   GET /api/v1/special-events
 * @access  Public / Optional Admin
 */
const getSpecialEvents = async (req, res, next) => {
  try {
    await ensureDefaultSpecialEvent();

    const admin = isAdminRequest(req);
    const { includeInactive, status } = req.query;

    const query = {};
    if (!admin || includeInactive !== "true") {
      if (!admin) {
        query.isActive = true;
        query.status = { $in: ["upcoming", "open", "full"] };
      }
    }
    if (status && status !== "all") {
      query.status = status;
    }

    const events = await SpecialEvent.find(query).sort({ isFeatured: -1, startDate: 1, createdAt: -1 });

    // Compute real-time paid enrollments & paid revenue for each event (strictly completed payments only)
    const enhancedEvents = await Promise.all(
      events.map(async (ev) => {
        const [paidStats] = await Registration.aggregate([
          {
            $match: {
              specialEventId: ev._id,
              paymentStatus: "completed"
            }
          },
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
              revenue: { $sum: "$amount" }
            }
          }
        ]);
        const paidCount = paidStats?.count || 0;
        const paidRevenue = paidStats?.revenue || 0;
        const evObj = ev.toObject();
        if (!admin) {
          delete evObj.zoomLink;
          delete evObj.whatsappGroupLink;
        }
        evObj.enrolledCount = paidCount;
        evObj.paidRevenue = paidRevenue;
        evObj.spotsAvailable = Math.max(0, (ev.capacity || 50) - paidCount);
        evObj.isFull = evObj.spotsAvailable <= 0 || ev.status === "full";
        if (!Array.isArray(evObj.slots) || evObj.slots.length === 0) {
          evObj.slots = evObj.timingSlot ? [evObj.timingSlot] : [];
        }
        return evObj;
      })
    );

    return ApiResponse.success(res, enhancedEvents, "Special events retrieved successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get single special event by ID or slug (Admin also gets enrolled student roster)
 * @route   GET /api/v1/special-events/:idOrSlug
 * @access  Public / Optional Admin
 */
const getSpecialEventById = async (req, res, next) => {
  try {
    const { idOrSlug } = req.params;
    const admin = isAdminRequest(req);

    const isObjectId = mongoose.Types.ObjectId.isValid(idOrSlug);
    const event = await SpecialEvent.findOne(
      isObjectId ? { _id: idOrSlug } : { slug: idOrSlug.toLowerCase().trim() }
    );

    if (!event || (!admin && !event.isActive)) {
      return next(ApiError.notFound(`Special event "${idOrSlug}" not found`));
    }

    const paidRegistrations = await Registration.find({
      specialEventId: event._id,
      paymentStatus: "completed"
    }).sort({ createdAt: -1 });

    const evObj = event.toObject();
    evObj.enrolledCount = paidRegistrations.length;
    evObj.spotsAvailable = Math.max(0, (event.capacity || 50) - paidRegistrations.length);
    evObj.isFull = evObj.spotsAvailable <= 0 || event.status === "full";
    if (!Array.isArray(evObj.slots) || evObj.slots.length === 0) {
      evObj.slots = evObj.timingSlot ? [evObj.timingSlot] : [];
    }

    if (admin) {
      evObj.students = paidRegistrations;
    } else {
      delete evObj.zoomLink;
      delete evObj.whatsappGroupLink;
    }

    return ApiResponse.success(res, evObj, "Special event details retrieved");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create a new special event / special batch
 * @route   POST /api/v1/special-events
 * @access  Private (Admin)
 */
const createSpecialEvent = async (req, res, next) => {
  try {
    const {
      slug,
      title,
      titleKn,
      badge,
      badgeKn,
      eventDateLabel,
      startDate,
      endDate,
      duration,
      ageLimit,
      accessLabel,
      altAccessOptions,
      timingSlot,
      slots,
      price,
      memberPrice,
      memberPriceLabel,
      paymentNote,
      originalPrice,
      capacity,
      description,
      descriptionKn,
      highlights,
      instructorName,
      image,
      gallery,
      zoomLink,
      whatsappGroupLink,
      status,
      isFeatured,
      isActive,
      billingMode,
      subscriptionConfig
    } = req.body;

    if (!title || !eventDateLabel || !timingSlot || !description) {
      return next(
        ApiError.badRequest("Title, event date label, timing slot, and description are required.")
      );
    }

    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 1) {
      return next(ApiError.badRequest("Registration amount must be a valid number greater than ₹0."));
    }

    let resolvedSlug = slug
      ? String(slug).toLowerCase().trim()
      : generateSlug(title, eventDateLabel);

    const existing = await SpecialEvent.findOne({ slug: resolvedSlug });
    if (existing) {
      resolvedSlug = `${resolvedSlug}-${Date.now().toString().slice(-4)}`;
    }

    const normalizedSlots = Array.isArray(slots)
      ? slots.map((s) => String(s).trim()).filter(Boolean)
      : typeof slots === "string"
        ? slots.split(",").map((s) => s.trim()).filter(Boolean)
        : [];

    if (normalizedSlots.length === 0 && timingSlot) {
      normalizedSlots.push(String(timingSlot).trim());
    }

    const normalizedHighlights = Array.isArray(highlights)
      ? highlights.map((h) => String(h).trim()).filter(Boolean)
      : typeof highlights === "string"
        ? highlights.split("\n").map((h) => h.trim()).filter(Boolean)
        : [];

    const parsedStartDate = startDate ? new Date(startDate) : new Date();
    const parsedEndDate = endDate
      ? new Date(endDate)
      : new Date(parsedStartDate.getTime() + 21 * 24 * 60 * 60 * 1000);

    const resolvedBillingMode = normalizeBillingMode(billingMode, "one_time");
    const resolvedSubConfig = normalizeSubscriptionConfig(subscriptionConfig, {});
    if (resolvedBillingMode !== "one_time") {
      if (resolvedSubConfig.price <= 0) {
        return next(
          ApiError.badRequest("Subscription price (₹) must be greater than 0 when subscription billing is enabled.")
        );
      }
      try {
        resolvedSubConfig.razorpayPlanId = await ensureRazorpayPlan({
          existingConfig: {},
          nextConfig: resolvedSubConfig,
          itemName: `${String(title).trim()} · ${String(eventDateLabel).trim()}`,
          itemDescription: `SHASH Studios — ${String(title).trim()} recurring subscription`
        });
      } catch (rzpErr) {
        console.error("Failed to create Razorpay Plan for special event:", rzpErr);
        return next(
          ApiError.badRequest(
            rzpErr?.error?.description ||
              "Failed to create Razorpay subscription plan. Verify Razorpay keys & Subscriptions activation."
          )
        );
      }
    }

    const event = await SpecialEvent.create({
      slug: resolvedSlug,
      title: String(title).trim(),
      titleKn: titleKn ? String(titleKn).trim() : String(title).trim(),
      badge: badge ? String(badge).trim() : `SPECIAL EVENT · ${String(eventDateLabel).toUpperCase()}`,
      badgeKn: badgeKn ? String(badgeKn).trim() : "ವಿಶೇಷ ಬ್ಯಾಚ್ · ಸೀಮಿತ ಸೀಟುಗಳು",
      eventDateLabel: String(eventDateLabel).trim(),
      startDate: parsedStartDate,
      endDate: parsedEndDate,
      duration: duration ? String(duration).trim() : "21 Days · 60 Mins Daily",
      ageLimit: ageLimit ? String(ageLimit).trim() : "",
      accessLabel: accessLabel ? String(accessLabel).trim() : "Zoom Live",
      altAccessOptions: Array.isArray(altAccessOptions)
        ? altAccessOptions
          .filter((o) => o && o.label && Number(o.price) > 0)
          .map((o) => ({
            platform: String(o.platform || "other").toLowerCase().trim(),
            label: String(o.label).trim(),
            price: Number(o.price),
            url: o.url ? String(o.url).trim() : "",
            note: o.note ? String(o.note).trim() : ""
          }))
        : [],
      timingSlot: normalizedSlots[0] || String(timingSlot).trim(),
      slots: normalizedSlots,
      price: parsedPrice,
      memberPrice: Math.max(0, Number(memberPrice) || 0),
      memberPriceLabel: memberPriceLabel ? String(memberPriceLabel).trim() : "YouTube Members",
      paymentNote: paymentNote
        ? String(paymentNote).trim()
        : "One-time payment for whole 21 days (Zoom live class + WhatsApp group access)",
      originalPrice: Number(originalPrice) || 0,
      capacity: Math.max(1, Number(capacity) || 50),
      description: String(description).trim(),
      descriptionKn: descriptionKn ? String(descriptionKn).trim() : String(description).trim(),
      highlights: normalizedHighlights,
      instructorName: instructorName ? String(instructorName).trim() : "Sushii",
      image: image ? String(image).trim() : "challenge-21",
      gallery: Array.isArray(gallery)
        ? gallery
            .filter((g) => g && g.image && String(g.image).trim())
            .map((g) => ({
              image: String(g.image).trim(),
              label: g.label ? String(g.label).trim() : "",
              tag: g.tag ? String(g.tag).trim().toLowerCase() : ""
            }))
        : [],
      zoomLink: zoomLink ? String(zoomLink).trim() : "",
      whatsappGroupLink: whatsappGroupLink ? String(whatsappGroupLink).trim() : "",
      status: status || "open",
      isFeatured: isFeatured !== undefined ? Boolean(isFeatured) : true,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      billingMode: resolvedBillingMode,
      subscriptionConfig: resolvedSubConfig
    });

    return ApiResponse.created(res, event, "Special event created successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update a special event
 * @route   PUT /api/v1/special-events/:id
 * @access  Private (Admin)
 */
const updateSpecialEvent = async (req, res, next) => {
  try {
    const event = await SpecialEvent.findById(req.params.id);
    if (!event) {
      return next(ApiError.notFound("Special event not found"));
    }

    const allowedFields = [
      "title",
      "titleKn",
      "badge",
      "badgeKn",
      "eventDateLabel",
      "startDate",
      "endDate",
      "duration",
      "ageLimit",
      "accessLabel",
      "timingSlot",
      "price",
      "memberPrice",
      "memberPriceLabel",
      "paymentNote",
      "originalPrice",
      "capacity",
      "description",
      "descriptionKn",
      "instructorName",
      "image",
      "zoomLink",
      "whatsappGroupLink",
      "status",
      "isFeatured",
      "isActive"
    ];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        if (field === "price") {
          const parsedPrice = Number(req.body.price);
          if (!Number.isFinite(parsedPrice) || parsedPrice < 1) {
            return next(ApiError.badRequest("Registration amount must be at least ₹1."));
          }
          event.price = parsedPrice;
        } else if (field === "memberPrice") {
          event.memberPrice = Math.max(0, Number(req.body.memberPrice) || 0);
        } else if (field === "originalPrice") {
          event.originalPrice = Math.max(0, Number(req.body.originalPrice) || 0);
        } else if (field === "capacity") {
          event.capacity = Math.max(1, Number(req.body.capacity) || 50);
        } else {
          event[field] = req.body[field];
        }
      }
    }

    if (req.body.slots !== undefined) {
      const normalizedSlots = Array.isArray(req.body.slots)
        ? req.body.slots.map((s) => String(s).trim()).filter(Boolean)
        : typeof req.body.slots === "string"
          ? req.body.slots.split(",").map((s) => s.trim()).filter(Boolean)
          : [];
      event.slots = normalizedSlots.length > 0 ? normalizedSlots : [event.timingSlot];
      if (normalizedSlots.length > 0 && !req.body.timingSlot) {
        event.timingSlot = normalizedSlots[0];
      }
    }

    if (req.body.gallery !== undefined) {
      event.gallery = Array.isArray(req.body.gallery)
        ? req.body.gallery
            .filter((g) => g && g.image && String(g.image).trim())
            .map((g) => ({
              image: String(g.image).trim(),
              label: g.label ? String(g.label).trim() : "",
              tag: g.tag ? String(g.tag).trim().toLowerCase() : ""
            }))
        : [];
    }

    if (req.body.altAccessOptions !== undefined) {
      event.altAccessOptions = Array.isArray(req.body.altAccessOptions)
        ? req.body.altAccessOptions
          .filter((o) => o && o.label && Number(o.price) > 0)
          .map((o) => ({
            platform: String(o.platform || "other").toLowerCase().trim(),
            label: String(o.label).trim(),
            price: Number(o.price),
            url: o.url ? String(o.url).trim() : "",
            note: o.note ? String(o.note).trim() : ""
          }))
        : [];
    }

    if (req.body.highlights !== undefined) {
      event.highlights = Array.isArray(req.body.highlights)
        ? req.body.highlights.map((h) => String(h).trim()).filter(Boolean)
        : typeof req.body.highlights === "string"
          ? req.body.highlights.split("\n").map((h) => h.trim()).filter(Boolean)
          : [];
    }

    if (req.body.billingMode !== undefined || req.body.subscriptionConfig !== undefined) {
      const nextBillingMode = normalizeBillingMode(req.body.billingMode, event.billingMode || "one_time");
      const existingSubCfg = event.subscriptionConfig
        ? event.subscriptionConfig.toObject?.() || event.subscriptionConfig
        : {};
      const nextSubCfg = normalizeSubscriptionConfig(req.body.subscriptionConfig, existingSubCfg);

      if (nextBillingMode !== "one_time") {
        if (nextSubCfg.price <= 0) {
          return next(
            ApiError.badRequest("Subscription price (₹) must be greater than 0 when subscription billing is enabled.")
          );
        }
        try {
          nextSubCfg.razorpayPlanId = await ensureRazorpayPlan({
            existingConfig: existingSubCfg,
            nextConfig: nextSubCfg,
            itemName: `${event.title} · ${event.eventDateLabel}`,
            itemDescription: `SHASH Studios — ${event.title} recurring subscription`
          });
        } catch (rzpErr) {
          console.error("Failed to sync Razorpay Plan for special event:", rzpErr);
          return next(
            ApiError.badRequest(
              rzpErr?.error?.description ||
                "Failed to sync Razorpay subscription plan. Verify Razorpay keys & Subscriptions activation."
            )
          );
        }
      }

      event.billingMode = nextBillingMode;
      event.subscriptionConfig = nextSubCfg;
    }

    await event.save();

    return ApiResponse.success(res, event, "Special event updated successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete or soft-cancel a special event
 * @route   DELETE /api/v1/special-events/:id
 * @access  Private (Admin)
 */
const deleteSpecialEvent = async (req, res, next) => {
  try {
    const event = await SpecialEvent.findById(req.params.id);
    if (!event) {
      return next(ApiError.notFound("Special event not found"));
    }

    const regCount = await Registration.countDocuments({
      specialEventId: event._id,
      paymentStatus: "completed"
    });

    if (regCount > 0) {
      event.isActive = false;
      event.status = "cancelled";
      await event.save();
      return ApiResponse.success(
        res,
        event,
        `Special event deactivated because ${regCount} paid participant(s) are registered.`
      );
    }

    await SpecialEvent.findByIdAndDelete(req.params.id);
    return ApiResponse.success(res, null, "Special event deleted successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Register a participant for a Special Event (creates pending registration before Razorpay payment)
 * @route   POST /api/v1/special-events/:idOrSlug/register
 * @access  Public
 */
const registerForSpecialEvent = async (req, res, next) => {
  try {
    const { idOrSlug } = req.params;
    const {
      fullName,
      whatsapp,
      email,
      slot,
      pricingTier,
      billingType,
      languagePref,
      healthNotes,
      consentGiven
    } = req.body;

    if (!consentGiven) {
      return next(
        ApiError.badRequest("You must agree to the studio terms and consent to communications to proceed.")
      );
    }

    if (!fullName || typeof fullName !== "string" || fullName.trim().length < 2) {
      return next(ApiError.badRequest("Full name must be at least 2 characters long."));
    }

    const sanitizedPhone = String(whatsapp || "").replace(/[^0-9]/g, "");
    if (!/^[0-9]{10,12}$/.test(sanitizedPhone)) {
      return next(ApiError.badRequest("A valid 10 to 12 digit WhatsApp number is required."));
    }

    const normalizedEmail = email ? String(email).trim().toLowerCase() : "";
    if (normalizedEmail && !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      return next(ApiError.badRequest("Please enter a valid email address."));
    }

    const isObjectId = mongoose.Types.ObjectId.isValid(idOrSlug);
    const event = await SpecialEvent.findOne(
      isObjectId ? { _id: idOrSlug } : { slug: String(idOrSlug).toLowerCase().trim() }
    );

    if (!event || !event.isActive || event.status === "cancelled" || event.status === "completed") {
      return next(ApiError.notFound("This special event is no longer open for registration."));
    }

    const paidCount = await Registration.countDocuments({
      specialEventId: event._id,
      paymentStatus: "completed"
    });

    if (event.status === "full" || paidCount >= (event.capacity || 50)) {
      return next(
        ApiError.badRequest("All seats for this special batch are currently booked. Please reach out on WhatsApp.")
      );
    }

    if (typeof event.price !== "number" || event.price <= 0) {
      return next(ApiError.badRequest("This event does not have an online registration fee configured."));
    }

    const availableSlots =
      Array.isArray(event.slots) && event.slots.length > 0 ? event.slots : [event.timingSlot];
    const resolvedSlot =
      slot && availableSlots.includes(String(slot).trim())
        ? String(slot).trim()
        : availableSlots[0] || event.timingSlot;

    const clientIp =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      req.ip ||
      "";

    const eventBillingMode = event.billingMode || "one_time";
    let resolvedBillingType =
      billingType === "subscription"
        ? "subscription"
        : eventBillingMode === "subscription"
          ? "subscription"
          : "one_time";

    if (resolvedBillingType === "subscription" && eventBillingMode === "one_time") {
      return next(ApiError.badRequest("Subscription billing is not enabled for this special event."));
    }
    if (resolvedBillingType === "one_time" && eventBillingMode === "subscription") {
      resolvedBillingType = "subscription";
    }

    const isMemberTier =
      resolvedBillingType === "one_time" &&
      pricingTier === "youtube_member" &&
      typeof event.memberPrice === "number" &&
      event.memberPrice > 0;
    const resolvedPricingTier = isMemberTier ? "youtube_member" : "standard";
    const resolvedAmount =
      resolvedBillingType === "subscription"
        ? Number(event.subscriptionConfig?.price || 0)
        : isMemberTier
          ? event.memberPrice
          : event.price;

    if (!Number.isFinite(resolvedAmount) || resolvedAmount <= 0) {
      return next(ApiError.badRequest("Invalid fee configuration for the selected payment option."));
    }

    const baseTitle = event.eventDateLabel
      ? `${event.title} · ${event.eventDateLabel}`
      : event.title;
    const displayTitle = isMemberTier
      ? `${baseTitle} (${event.memberPriceLabel || "YouTube Member"})`
      : baseTitle;

    const registration = await Registration.create({
      fullName: fullName.trim(),
      whatsapp: sanitizedPhone,
      email: normalizedEmail,
      workshopId: event.slug,
      workshopTitle: displayTitle,
      registrationType: "special_event",
      specialEventId: event._id,
      pricingTier: resolvedPricingTier,
      billingType: resolvedBillingType,
      slot: resolvedSlot,
      originalSlotSnapshot: {
        slotTime: resolvedSlot,
        batchTitle: displayTitle,
        bookedAt: new Date()
      },
      amount: resolvedAmount,
      languagePref: languagePref || "both",
      healthNotes: healthNotes || "beginner",
      paymentMethod: "razorpay",
      upiReference: "",
      paymentStatus: "pending",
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
        specialEventId: event._id,
        eventDateLabel: event.eventDateLabel,
        slot: registration.slot,
        amount: registration.amount,
        billingType: registration.billingType,
        whatsapp: registration.whatsapp,
        email: registration.email,
        paymentStatus: registration.paymentStatus,
        createdAt: registration.createdAt
      },
      "Special event registration initiated! Proceeding to secure payment."
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSpecialEvents,
  getSpecialEventById,
  createSpecialEvent,
  updateSpecialEvent,
  deleteSpecialEvent,
  registerForSpecialEvent
};

