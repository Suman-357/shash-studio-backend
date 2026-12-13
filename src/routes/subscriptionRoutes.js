const express = require("express");
const router = express.Router();
const {
  createSubscription,
  verifySubscription,
  getSubscriptions,
  getSubscriptionById,
  pauseSubscription,
  resumeSubscription,
  cancelSubscription,
  syncSubscription
} = require("../controllers/subscriptionController");
const { protect } = require("../middlewares/authMiddleware");
const { submissionLimiter } = require("../middlewares/rateLimiter");

// Public — called from student checkout flow
router.post("/create", submissionLimiter, createSubscription);
router.post("/verify", submissionLimiter, verifySubscription);

// Private (Admin) — Subscription management & lifecycle controls
router.get("/", protect, getSubscriptions);
router.get("/:id", protect, getSubscriptionById);
router.post("/:id/pause", protect, pauseSubscription);
router.post("/:id/resume", protect, resumeSubscription);
router.post("/:id/cancel", protect, cancelSubscription);
router.post("/:id/sync", protect, syncSubscription);

module.exports = router;
