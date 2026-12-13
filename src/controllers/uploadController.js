const ApiResponse = require("../utils/apiResponse");
const ApiError = require("../utils/apiError");
const { isR2Configured, uploadToR2, deleteFromR2 } = require("../services/r2Service");

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif"
]);

/**
 * @desc    Check if Cloudflare R2 media storage is configured
 * @route   GET /api/v1/uploads/status
 * @access  Private (Admin)
 */
const getUploadStatus = async (_req, res) => {
  return ApiResponse.success(
    res,
    { configured: isR2Configured() },
    isR2Configured()
      ? "Cloudflare R2 storage is active"
      : "Cloudflare R2 credentials are not configured yet"
  );
};

/**
 * @desc    Upload an image to Cloudflare R2 (Admin only)
 * @route   POST /api/v1/uploads/image
 * @access  Private (Admin)
 */
const uploadImage = async (req, res, next) => {
  try {
    if (!isR2Configured()) {
      return next(
        ApiError.internal(
          "Cloudflare R2 is not configured on the backend yet. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_URL in backend/.env."
        )
      );
    }

    if (!req.file || !req.file.buffer) {
      return next(ApiError.badRequest("Please attach an image file under the 'file' field."));
    }

    if (!ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
      return next(
        ApiError.badRequest("Unsupported file type. Only JPG, PNG, WebP, and AVIF images are allowed.")
      );
    }

    const folder = req.body?.folder || req.query?.folder || "general";
    const result = await uploadToR2({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      folder,
      originalName: req.file.originalname
    });

    return ApiResponse.created(
      res,
      {
        url: result.url,
        key: result.key,
        mimeType: req.file.mimetype,
        size: req.file.size
      },
      "Image uploaded to Cloudflare R2 successfully"
    );
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete an image from Cloudflare R2 (Admin only)
 * @route   DELETE /api/v1/uploads
 * @access  Private (Admin)
 */
const deleteImage = async (req, res, next) => {
  try {
    const keyOrUrl = req.body?.url || req.body?.key || req.query?.url || req.query?.key;
    if (!keyOrUrl) {
      return next(ApiError.badRequest("Please provide an image url or key to delete."));
    }

    const result = await deleteFromR2(keyOrUrl);
    return ApiResponse.success(res, result, "Image removed from Cloudflare R2");
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getUploadStatus,
  uploadImage,
  deleteImage
};
