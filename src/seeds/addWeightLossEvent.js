const mongoose = require("mongoose");
const env = require("../config/env");
const SpecialEvent = require("../models/SpecialEvent");

const WEIGHT_LOSS_EVENT = {
  slug: "3-months-weight-loss-transformation",
  title: "3 Months Weight Loss Transformation",
  titleKn: "3 ತಿಂಗಳ ತೂಕ ಇಳಿಸುವ ವಿಶೇಷ ಬ್ಯಾಚ್",
  badge: "3 MONTHS TRANSFORMATION · SPECIAL BATCH",
  badgeKn: "3 ತಿಂಗಳ ವಿಶೇಷ ತೂಕ ಇಳಿಸುವ ಬ್ಯಾಚ್",
  eventDateLabel: "3 Months Program",
  startDate: new Date("2026-12-10T00:30:00.000Z"),
  endDate: new Date("2027-03-10T01:30:00.000Z"),
  duration: "3 Months · Guided Yoga & Fat Loss",
  ageLimit: "14 years & above",
  accessLabel: "Zoom Live",
  altAccessOptions: [],
  timingSlot: "6:00 AM – 7:00 AM IST",
  slots: ["6:00 AM – 7:00 AM IST", "6:30 PM – 7:30 PM IST"],
  price: 899,
  memberPrice: 0,
  originalPrice: 1499,
  paymentNote:
    "Special 3 Months Weight Loss Transformation batch — ₹899 (Zoom live classes + WhatsApp support group)",
  capacity: 60,
  description:
    "Achieve sustainable, natural weight loss over 3 months with Sushii's structured fat-burn yoga, core strength conditioning, mindful nutrition guidance, and daily accountability live on Zoom.",
  descriptionKn:
    "ಸುಶೀ ಅವರ ಮಾರ್ಗದರ್ಶನದಲ್ಲಿ 3 ತಿಂಗಳ ಕಾಲ ನೈಸರ್ಗಿಕ ಮತ್ತು ಆರೋಗ್ಯಕರ ತೂಕ ಇಳಿಸುವ ಯೋಗ, ಶಕ್ತಿ ತರಬೇತಿ ಮತ್ತು ಆಹಾರ ಮಾರ್ಗದರ್ಶನದ ವಿಶೇಷ ಆನ್‌ಲೈನ್ ಬ್ಯಾಚ್.",
  highlights: [
    "3 Months Guided Fat-Loss & Strength Yoga",
    "Real Proven Transformation Results",
    "Bilingual Live Zoom Sessions (Kannada & English)",
    "Daily Accountability & WhatsApp Support Group"
  ],
  instructorName: "Sushii",
  image: "weight-loss-3m",
  gallery: [
    { image: "weight-loss-after-1", label: "After Transformation", tag: "after" },
    { image: "weight-loss-before-1", label: "Before (63 kg)", tag: "before" },
    { image: "weight-loss-before-2", label: "Before Journey", tag: "before" },
    { image: "weight-loss-after-2", label: "After · Fit & Strong", tag: "after" },
    { image: "weight-loss-after-3", label: "After · Confident & Active", tag: "after" }
  ],
  status: "open",
  isFeatured: true,
  isActive: true
};

async function run() {
  try {
    await mongoose.connect(env.MONGODB_URI);
    const updated = await SpecialEvent.findOneAndUpdate(
      { slug: WEIGHT_LOSS_EVENT.slug },
      { $set: WEIGHT_LOSS_EVENT },
      { upsert: true, new: true, runValidators: true }
    );
    console.log("✅ Upserted Special Event:", updated.title, "| Price: ₹" + updated.price, "| Gallery photos:", updated.gallery.length);
  } catch (err) {
    console.error("❌ Failed to upsert Special Event:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
