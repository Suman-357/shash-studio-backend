const Workshop = require("../models/Workshop");
const Batch = require("../models/Batch");
const Registration = require("../models/Registration");
const ApiResponse = require("../utils/apiResponse");
const ApiError = require("../utils/apiError");

/**
 * Compute live spotsLeft for a workshop from its active/upcoming Batches minus paid registrations.
 */
const enrichWorkshopsWithLiveSpots = async (workshops) => {
  if (!Array.isArray(workshops) || workshops.length === 0) return [];

  const workshopIds = workshops.map((w) => w._id);
  const slugs = workshops.map((w) => w.slug).filter(Boolean);

  const [batches, paidCounts] = await Promise.all([
    Batch.find({
      workshopId: { $in: workshopIds },
      status: { $in: ["upcoming", "active", "rescheduled"] }
    })
      .select("workshopId capacity")
      .lean(),
    Registration.aggregate([
      {
        $match: {
          workshopId: { $in: slugs },
          registrationType: { $ne: "special_event" },
          paymentStatus: "completed"
        }
      },
      {
        $group: {
          _id: "$workshopId",
          count: { $sum: 1 }
        }
      }
    ])
  ]);

  const capacityByWorkshopId = new Map();
  for (const b of batches) {
    const key = String(b.workshopId);
    capacityByWorkshopId.set(key, (capacityByWorkshopId.get(key) || 0) + (b.capacity || 0));
  }

  const paidBySlug = new Map(paidCounts.map((p) => [p._id, p.count]));

  return workshops.map((w) => {
    const obj = typeof w.toObject === "function" ? w.toObject() : { ...w };
    const totalCapacity = capacityByWorkshopId.get(String(obj._id));
    if (typeof totalCapacity === "number" && totalCapacity > 0) {
      const paid = paidBySlug.get(obj.slug) || 0;
      obj.spotsLeft = Math.max(0, totalCapacity - paid);
    }
    return obj;
  });
};

/**
 * @desc    Get all active workshops
 * @route   GET /api/v1/workshops
 * @access  Public
 */
const getWorkshops = async (req, res, next) => {
  try {
    const { category, section } = req.query;
    const query = { isActive: true };

    if (section && section !== "all") {
      query.section = section;
    }

    if (category && category !== "all") {
      query.category = category;
    }

    const workshops = await Workshop.find(query)
      .select("-zoomLink -whatsappGroupLink")
      .sort({ order: 1, createdAt: 1 });

    // Hide workshops whose linked batches are all cancelled or completed
    const workshopIds = workshops.map((w) => w._id);
    const linkedBatches = await Batch.find({ workshopId: { $in: workshopIds } })
      .select("workshopId status")
      .lean();

    const batchStatusesByWorkshop = new Map();
    for (const b of linkedBatches) {
      const key = String(b.workshopId);
      if (!batchStatusesByWorkshop.has(key)) batchStatusesByWorkshop.set(key, []);
      batchStatusesByWorkshop.get(key).push(b.status);
    }

    const openStatuses = new Set(["upcoming", "active", "rescheduled"]);
    const visibleWorkshops = workshops.filter((w) => {
      const statuses = batchStatusesByWorkshop.get(String(w._id));
      // If no Batch docs exist for this workshop, keep it visible (controlled by Workshop.isActive)
      if (!statuses || statuses.length === 0) return true;
      // Otherwise require at least one open (upcoming / active / rescheduled) batch
      return statuses.some((st) => openStatuses.has(st));
    });

    const enriched = await enrichWorkshopsWithLiveSpots(visibleWorkshops);
    return ApiResponse.success(res, enriched, "Workshops fetched successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get single workshop by slug or ID
 * @route   GET /api/v1/workshops/:idOrSlug
 * @access  Public
 */
const getWorkshopById = async (req, res, next) => {
  try {
    const { idOrSlug } = req.params;
    let workshop;

    if (idOrSlug.match(/^[0-9a-fA-F]{24}$/)) {
      workshop = await Workshop.findById(idOrSlug).select("-zoomLink -whatsappGroupLink");
    } else {
      workshop = await Workshop.findOne({ slug: idOrSlug.toLowerCase() }).select("-zoomLink -whatsappGroupLink");
    }

    if (!workshop) {
      return next(ApiError.notFound(`Workshop not found with id or slug ${idOrSlug}`));
    }

    const [enriched] = await enrichWorkshopsWithLiveSpots([workshop]);
    return ApiResponse.success(res, enriched, "Workshop details retrieved");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create new workshop (Admin only)
 * @route   POST /api/v1/workshops
 * @access  Private (Admin)
 */
const createWorkshop = async (req, res, next) => {
  try {
    const workshop = await Workshop.create(req.body);
    return ApiResponse.created(res, workshop, "Workshop created successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update workshop (Admin only)
 * @route   PUT /api/v1/workshops/:id
 * @access  Private (Admin)
 */
const updateWorkshop = async (req, res, next) => {
  try {
    const workshop = await Workshop.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });

    if (!workshop) {
      return next(ApiError.notFound(`Workshop not found with id ${req.params.id}`));
    }

    return ApiResponse.success(res, workshop, "Workshop updated successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete workshop (Admin only)
 * @route   DELETE /api/v1/workshops/:id
 * @access  Private (Superadmin)
 */
const deleteWorkshop = async (req, res, next) => {
  try {
    const workshop = await Workshop.findByIdAndDelete(req.params.id);

    if (!workshop) {
      return next(ApiError.notFound(`Workshop not found with id ${req.params.id}`));
    }

    return ApiResponse.success(res, null, "Workshop deleted successfully");
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getWorkshops,
  getWorkshopById,
  createWorkshop,
  updateWorkshop,
  deleteWorkshop,
};
