const express = require("express");
const multer = require("multer");
const router = express.Router();
const { protect } = require("../middlewares/authMiddleware");
const { getUploadStatus, uploadImage, deleteImage } = require("../controllers/uploadController");
const ApiError = require("../utils/apiError");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024 // 8 MB max image size
  }
});

const handleMulterUpload = (req, res, next) => {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return next(ApiError.badRequest("Image is too large. Maximum allowed size is 8 MB."));
    }
    return next(ApiError.badRequest(err.message || "File upload failed."));
  });
};

// All media upload routes are strictly Admin-only
router.get("/status", protect, getUploadStatus);
router.post("/image", protect, handleMulterUpload, uploadImage);
router.delete("/", protect, deleteImage);

module.exports = router;
