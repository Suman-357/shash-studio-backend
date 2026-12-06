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
  duration: "3 Months · Mon – Fri (5:30 – 6:30 AM)",
  ageLimit: "14 years & above",
  accessLabel: "Zoom Live",
  altAccessOptions: [],
  timingSlot: "5:30 AM – 6:30 AM IST (Mon – Fri)",
  slots: ["5:30 AM – 6:30 AM IST (Mon – Fri)"],
  price: 1200,
  monthlyPrice: 400,
  monthlyPriceLabel: "Monthly Payment",
  memberPrice: 0,
  originalPrice: 1800,
  paymentNote:
    "Choose One-Time Payment ₹1,200 (full 3 months) or Monthly Payment ₹400/month (Mon–Fri Zoom Live + Diet Chart + Personal Guidance, Regular Monitoring, WhatsApp Community & Exciting Prizes Every Month!)",
  capacity: 60,
  description:
    "Achieve sustainable, natural weight loss over 3 months with Sushii. Includes Monday–Friday morning live sessions (5:30 – 6:30 AM), diet chart, personal guidance, regular monitoring, WhatsApp community, and exciting prizes every month!",
  descriptionKn:
    "ಸುಶೀ ಅವರ ಮಾರ್ಗದರ್ಶನದಲ್ಲಿ 3 ತಿಂಗಳ ಕಾಲ ನೈಸರ್ಗಿಕ ತೂಕ ಇಳಿಸುವ ವಿಶೇಷ ಬ್ಯಾಚ್. ಸೋಮವಾರದಿಂದ ಶುಕ್ರವಾರ ಬೆಳಿಗ್ಗೆ 5:30–6:30 ಜೂಮ್ ತರಗತಿಗಳು, ಆಹಾರ ಪಟ್ಟಿ (Diet Chart), ವೈಯಕ್ತಿಕ ಮಾರ್ಗದರ್ಶನ, ನಿಯಮಿತ ಮೇಲ್ವಿಚಾರಣೆ, ವಾಟ್ಸಾಪ್ ಸಮುದಾಯ ಮತ್ತು ಪ್ರತಿ ತಿಂಗಳು ಆಕರ್ಷಕ ಬಹುಮಾನಗಳು!",
  highlights: [
    "Diet Chart Provided & Regular Monitoring",
    "Personal Guidance & WhatsApp Community",
    "Morning 5:30 – 6:30 AM (Monday to Friday)",
    "Exciting Prizes Every Month for Participants!"
  ],
  instructorName: "Sushii",
  image: "weight-loss-after-2",
  gallery: [
    { image: "weight-loss-before", label: "Before", tag: "before" },
    { image: "weight-loss-after-2", label: "After Transformation", tag: "after" }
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
