const GalleryPhoto = require("../models/GalleryPhoto");
const ApiResponse = require("../utils/apiResponse");
const ApiError = require("../utils/apiError");

/**
 * @desc    Get gallery / hero studio photos (public returns active only; ?all=true for admin)
 * @route   GET /api/v1/gallery
 * @access  Public
 */
const getGalleryPhotos = async (req, res, next) => {
  try {
    const { placement, all } = req.query;
    const query = {};
    if (all !== "true") {
      query.isActive = true;
    }
    if (placement && ["hero", "studio"].includes(placement)) {
      query.placement = placement;
    }

    const photos = await GalleryPhoto.find(query).sort({ order: 1, createdAt: -1 }).lean();
    return ApiResponse.success(res, photos, "Gallery photos retrieved");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Create a gallery / hero studio photo
 * @route   POST /api/v1/gallery
 * @access  Private (Admin)
 */
const createGalleryPhoto = async (req, res, next) => {
  try {
    const {
      title,
      titleKn = "",
      tag = "SHASH Studios",
      tagKn = "",
      placement = "studio",
      imageUrl,
      objectPosition = "center 50%",
      order = 0,
      isActive = true
    } = req.body;

    if (!title || !String(title).trim()) {
      return next(ApiError.badRequest("Photo title is required"));
    }
    if (!imageUrl || !String(imageUrl).trim()) {
      return next(ApiError.badRequest("Image URL is required"));
    }

    const photo = await GalleryPhoto.create({
      title: String(title).trim(),
      titleKn: String(titleKn || "").trim(),
      tag: String(tag || "SHASH Studios").trim(),
      tagKn: String(tagKn || "").trim(),
      placement: ["hero", "studio"].includes(placement) ? placement : "studio",
      imageUrl: String(imageUrl).trim(),
      objectPosition: String(objectPosition || "center 50%").trim(),
      order: Number(order) || 0,
      isActive: Boolean(isActive)
    });

    return ApiResponse.created(res, photo, "Gallery photo added");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update a gallery / hero studio photo
 * @route   PUT /api/v1/gallery/:id
 * @access  Private (Admin)
 */
const updateGalleryPhoto = async (req, res, next) => {
  try {
    const allowed = [
      "title",
      "titleKn",
      "tag",
      "tagKn",
      "placement",
      "imageUrl",
      "objectPosition",
      "order",
      "isActive"
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    const photo = await GalleryPhoto.findByIdAndUpdate(req.params.id, updates, {
      new: true,
      runValidators: true
    });

    if (!photo) {
      return next(ApiError.notFound("Gallery photo not found"));
    }

    return ApiResponse.success(res, photo, "Gallery photo updated");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete a gallery / hero studio photo
 * @route   DELETE /api/v1/gallery/:id
 * @access  Private (Admin)
 */
const deleteGalleryPhoto = async (req, res, next) => {
  try {
    const photo = await GalleryPhoto.findByIdAndDelete(req.params.id);
    if (!photo) {
      return next(ApiError.notFound("Gallery photo not found"));
    }
    return ApiResponse.success(res, null, "Gallery photo deleted");
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getGalleryPhotos,
  createGalleryPhoto,
  updateGalleryPhoto,
  deleteGalleryPhoto
};
