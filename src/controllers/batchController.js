const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const Batch = require("../models/Batch");
const Registration = require("../models/Registration");
const Workshop = require("../models/Workshop");
const ApiResponse = require("../utils/apiResponse");
const ApiError = require("../utils/apiError");
const {
  normalizeBillingMode,
  normalizeSubscriptionConfig,
  ensureRazorpayPlan
} = require("../services/razorpaySubscriptionService");

/**
 * @desc    Get all batches with workshop details and occupancy
 * @route   GET /api/v1/batches
 * @access  Public (or Protected Admin)
 */
const getBatches = async (req, res, next) => {
  try {
    const { workshopId, status, search } = req.query;
    const query = {};

    if (workshopId) {
      if (mongoose.Types.ObjectId.isValid(workshopId)) {
        query.workshopId = workshopId;
      } else {
        const matchingWorkshop = await Workshop.findOne({
          $or: [{ slug: workshopId }, { _id: mongoose.Types.ObjectId.isValid(workshopId) ? workshopId : null }]
        });
        if (matchingWorkshop) {
          query.workshopId = matchingWorkshop._id;
        } else {
          // If workshopId doesn't match any workshop, return empty
          return ApiResponse.success(res, [], "No batches found for workshop");
        }
      }
    }
    if (status) query.status = status;
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: "i" } },
        { batchCode: { $regex: search, $options: "i" } },
        { slotTime: { $regex: search, $options: "i" } }
      ];
    }

    const batches = await Batch.find(query)
      .populate("workshopId", "title titleKn slug price category image objectPosition")
      .sort({ startDate: 1, slotTime: 1 });

    // Only expose zoomLink if request carries a valid Admin JWT
    let isAdminRequest = false;
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      try {
        jwt.verify(req.headers.authorization.split(" ")[1], env.JWT_SECRET);
        isAdminRequest = true;
      } catch (_err) {
        isAdminRequest = false;
      }
    }

    // Calculate real-time counts from registrations (scoped to this batch's workshop so shared time slots never mix)
    const enhancedBatches = await Promise.all(
      batches.map(async (batch) => {
        const workshopSlug = batch.workshopId?.slug;
        const slotFallback = workshopSlug
          ? { workshopId: workshopSlug, slot: batch.slotTime, registrationType: { $ne: "special_event" } }
          : { slot: batch.slotTime, registrationType: { $ne: "special_event" } };

        const actualCount = await Registration.countDocuments({
          $or: [
            { batchId: batch._id },
            slotFallback
          ],
          paymentStatus: "completed"
        });
        const batchObj = batch.toObject();
        if (!isAdminRequest) {
          delete batchObj.zoomLink;
          delete batchObj.whatsappGroupLink;
        }
        batchObj.enrolledCount = actualCount;
        batchObj.spotsAvailable = Math.max(0, batch.capacity - actualCount);
        batchObj.occupancyPercent = Math.round((actualCount / (batch.capacity || 20)) * 100);
        return batchObj;
      })
    );

    return ApiResponse.success(res, enhancedBatches, "Batches retrieved successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get single batch with all enrolled students
 * @route   GET /api/v1/batches/:id
 * @access  Private (Admin)
 */
const getBatchById = async (req, res, next) => {
  try {
    const batch = await Batch.findById(req.params.id)
      .populate("workshopId", "title titleKn slug price image objectPosition category");

    if (!batch) {
      return next(ApiError.notFound("Batch not found"));
    }

    // Get all confirmed students enrolled in this batch (scoped by workshop slug when matching slotTime)
    const workshopSlug = batch.workshopId?.slug;
    const slotFallback = workshopSlug
      ? { workshopId: workshopSlug, slot: batch.slotTime, registrationType: { $ne: "special_event" } }
      : { slot: batch.slotTime, registrationType: { $ne: "special_event" } };

    const students = await Registration.find({
      $or: [
        { batchId: batch._id },
        slotFallback
      ],
      paymentStatus: "completed"
    }).sort({ createdAt: -1 });

    const batchData = batch.toObject();
    batchData.students = students;
    batchData.enrolledCount = students.length;
    batchData.spotsAvailable = Math.max(0, batch.capacity - students.length);

    return ApiResponse.success(res, batchData, "Batch details and student roster retrieved");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create new batch slot
 * @route   POST /api/v1/batches
 * @access  Private (Admin)
 */
const createBatch = async (req, res, next) => {
  try {
    const {
      workshopId,
      batchCode,
      title,
      titleKn,
      section = "yoga",
      slotTime,
      startDate,
      endDate,
      capacity = 20,
      zoomLink = "",
      whatsappGroupLink = "",
      instructorName = "Sushii & Team",
      billingMode = "one_time",
      subscriptionConfig
    } = req.body;

    if (!workshopId || !title || !slotTime) {
      return next(ApiError.badRequest("Workshop, title, and slot timing are required"));
    }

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
          itemName: `${title} (${slotTime})`,
          itemDescription: `SHASH Studios — ${title} recurring subscription`
        });
      } catch (rzpErr) {
        console.error("Failed to create Razorpay Plan for batch:", rzpErr);
        return next(
          ApiError.badRequest(
            rzpErr?.error?.description ||
              "Failed to create Razorpay subscription plan. Verify Razorpay keys & Subscriptions activation."
          )
        );
      }
    }

    const genCode = batchCode || `BATCH-${Date.now().toString().slice(-6)}`;

    const batch = await Batch.create({
      workshopId,
      batchCode: genCode.toUpperCase(),
      title,
      titleKn: titleKn || title,
      section: section || "yoga",
      slotTime,
      startDate: startDate || new Date(),
      endDate: endDate || new Date(Date.now() + 21 * 24 * 60 * 60 * 1000), // Default 21 days
      capacity: Number(capacity),
      zoomLink,
      whatsappGroupLink: String(whatsappGroupLink || "").trim(),
      instructorName,
      billingMode: resolvedBillingMode,
      subscriptionConfig: resolvedSubConfig
    });

    return ApiResponse.created(res, batch, "New batch created successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update batch / slot timing details
 * @route   PUT /api/v1/batches/:id
 * @access  Private (Admin)
 */
const updateBatch = async (req, res, next) => {
  try {
    const {
      title,
      titleKn,
      section,
      slotTime,
      capacity,
      status,
      zoomLink,
      whatsappGroupLink,
      instructorName,
      startDate,
      endDate,
      workshopImage,
      workshopObjectPosition,
      workshopPrice,
      billingMode,
      subscriptionConfig
    } = req.body;

    const batch = await Batch.findById(req.params.id);
    if (!batch) {
      return next(ApiError.notFound("Batch not found"));
    }

    const previousSlotTime = batch.slotTime;

    if (title) batch.title = title;
    if (titleKn) batch.titleKn = titleKn;
    if (section) batch.section = section;
    if (slotTime) batch.slotTime = slotTime;
    if (capacity !== undefined) batch.capacity = Number(capacity);
    if (status) batch.status = status;
    if (zoomLink !== undefined) batch.zoomLink = zoomLink;
    if (whatsappGroupLink !== undefined) batch.whatsappGroupLink = String(whatsappGroupLink || "").trim();
    if (instructorName) batch.instructorName = instructorName;
    if (startDate) batch.startDate = startDate;
    if (endDate) batch.endDate = endDate;

    if (billingMode !== undefined || subscriptionConfig !== undefined) {
      const nextBillingMode = normalizeBillingMode(billingMode, batch.billingMode || "one_time");
      const existingSubCfg = batch.subscriptionConfig
        ? batch.subscriptionConfig.toObject?.() || batch.subscriptionConfig
        : {};
      const nextSubCfg = normalizeSubscriptionConfig(subscriptionConfig, existingSubCfg);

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
            itemName: `${batch.title} (${batch.slotTime})`,
            itemDescription: `SHASH Studios — ${batch.title} recurring subscription`
          });
        } catch (rzpErr) {
          console.error("Failed to sync Razorpay Plan for batch:", rzpErr);
          return next(
            ApiError.badRequest(
              rzpErr?.error?.description ||
                "Failed to sync Razorpay subscription plan. Verify Razorpay keys & Subscriptions activation."
            )
          );
        }
      }

      batch.billingMode = nextBillingMode;
      batch.subscriptionConfig = nextSubCfg;
    }

    await batch.save();

    // If a new R2 / custom cover photo or focal crop position was updated, sync to Workshop
    if (batch.workshopId) {
      const workshopUpdates = {};
      if (typeof workshopImage === "string" && workshopImage.trim()) {
        workshopUpdates.image = workshopImage.trim();
      }
      if (typeof workshopObjectPosition === "string" && workshopObjectPosition.trim()) {
        workshopUpdates.objectPosition = workshopObjectPosition.trim();
      }
      if (workshopPrice !== undefined && workshopPrice !== "" && !Number.isNaN(Number(workshopPrice))) {
        workshopUpdates.price = Math.max(0, Number(workshopPrice));
      }
      if (status) {
        const openCount = await Batch.countDocuments({
          workshopId: batch.workshopId,
          status: { $in: ["upcoming", "active", "rescheduled"] }
        });
        workshopUpdates.isActive = openCount > 0;
      }
      if (Object.keys(workshopUpdates).length > 0) {
        await Workshop.findByIdAndUpdate(batch.workshopId, workshopUpdates);
      }
    }

    // If slotTime changed, optionally sync or note in registrations
    if (slotTime && slotTime !== previousSlotTime) {
      batch.rescheduleReason = `Slot time modified from ${previousSlotTime} to ${slotTime}`;
      batch.rescheduledAt = new Date();
      await batch.save();
    }

    return ApiResponse.success(res, batch, "Batch updated successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Reschedule batch & migrate all enrolled students with full audit log
 * @route   POST /api/v1/batches/:id/reschedule
 * @access  Private (Admin)
 */
const rescheduleBatch = async (req, res, next) => {
  try {
    const { newSlotTime, newStartDate, newEndDate, reason } = req.body;

    if (!newSlotTime) {
      return next(ApiError.badRequest("New slot timing is required for rescheduling"));
    }

    const batch = await Batch.findById(req.params.id);
    if (!batch) {
      return next(ApiError.notFound("Batch not found"));
    }

    const oldSlot = batch.slotTime;

    // Find all registrations currently linked to this batch or slot
    const registrations = await Registration.find({
      $or: [{ batchId: batch._id }, { slot: oldSlot }]
    });

    // Update each student's registration with audit history
    const updatePromises = registrations.map(async (reg) => {
      reg.rescheduleHistory.push({
        fromSlotTime: oldSlot,
        toSlotTime: newSlotTime,
        fromBatchId: batch._id,
        toBatchId: batch._id,
        changedAt: new Date(),
        changedBy: "admin",
        reason: reason || "Batch schedule adjustment",
        studentNotified: true
      });
      reg.slot = newSlotTime;
      reg.batchId = batch._id;
      return reg.save();
    });

    await Promise.all(updatePromises);

    // Update batch record
    batch.slotTime = newSlotTime;
    if (newStartDate) batch.startDate = newStartDate;
    if (newEndDate) batch.endDate = newEndDate;
    batch.rescheduleReason = reason || "Batch timing rescheduled";
    batch.rescheduledAt = new Date();
    batch.status = "rescheduled";
    await batch.save();

    return ApiResponse.success(
      res,
      {
        batch,
        migratedStudentsCount: registrations.length,
        previousSlot: oldSlot,
        newSlot: newSlotTime
      },
      `Successfully rescheduled batch from "${oldSlot}" to "${newSlotTime}". Migrated ${registrations.length} student records.`
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get aggregated overview of slots, capacity, and revenue
 * @route   GET /api/v1/batches/overview/stats
 * @access  Private (Admin)
 */
const getBatchStats = async (req, res, next) => {
  try {
    const totalBatches = await Batch.countDocuments();
    const activeBatches = await Batch.countDocuments({ status: { $in: ["upcoming", "active"] } });
    const totalRegistrations = await Registration.countDocuments();
    const paidRegistrations = await Registration.countDocuments({ paymentStatus: "completed" });

    // Aggregate revenue
    const revenueAgg = await Registration.aggregate([
      { $match: { paymentStatus: "completed" } },
      { $group: { _id: null, totalRevenue: { $sum: "$amount" } } }
    ]);
    const totalRevenue = revenueAgg[0]?.totalRevenue || 0;

    // Slot distribution breakdown for paid registrations
    const slotDistribution = await Registration.aggregate([
      { $match: { paymentStatus: "completed" } },
      {
        $group: {
          _id: "$slot",
          count: { $sum: 1 },
          revenue: { $sum: "$amount" }
        }
      },
      { $sort: { count: -1 } }
    ]);

    return ApiResponse.success(
      res,
      {
        totalBatches,
        activeBatches,
        totalRegistrations,
        paidRegistrations,
        totalRevenue,
        slotDistribution
      },
      "Studio analytics and slot stats retrieved"
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete batch
 * @route   DELETE /api/v1/batches/:id
 * @access  Private (Admin)
 */
const deleteBatch = async (req, res, next) => {
  try {
    const batch = await Batch.findById(req.params.id);
    if (!batch) {
      return next(ApiError.notFound("Batch not found"));
    }

    // Check if students are registered
    const studentCount = await Registration.countDocuments({
      $or: [{ batchId: batch._id }, { slot: batch.slotTime }]
    });

    if (studentCount > 0) {
      // Soft cancel instead of hard delete
      batch.status = "cancelled";
      await batch.save();
      return ApiResponse.success(
        res,
        batch,
        `Batch marked as cancelled because ${studentCount} students are enrolled.`
      );
    }

    await Batch.findByIdAndDelete(req.params.id);
    return ApiResponse.success(res, null, "Batch deleted successfully");
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getBatches,
  getBatchById,
  createBatch,
  updateBatch,
  rescheduleBatch,
  getBatchStats,
  deleteBatch
};
