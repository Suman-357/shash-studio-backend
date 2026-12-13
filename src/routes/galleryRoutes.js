const express = require("express");
const router = express.Router();
const {
  getGalleryPhotos,
  createGalleryPhoto,
  updateGalleryPhoto,
  deleteGalleryPhoto
} = require("../controllers/galleryController");
const { protect } = require("../middlewares/authMiddleware");

router.get("/", getGalleryPhotos);
router.post("/", protect, createGalleryPhoto);
router.put("/:id", protect, updateGalleryPhoto);
router.delete("/:id", protect, deleteGalleryPhoto);

module.exports = router;
