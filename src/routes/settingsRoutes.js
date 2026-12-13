const express = require("express");
const router = express.Router();
const { protect } = require("../middlewares/authMiddleware");
const { getSiteSettings, updateSiteSettings } = require("../controllers/settingsController");

router.get("/", getSiteSettings);
router.put("/", protect, updateSiteSettings);

module.exports = router;
