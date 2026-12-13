const mongoose = require("mongoose");
const env = require("../config/env");
const SpecialEvent = require("../models/SpecialEvent");

const WEIGHT_LOSS_EVENING_EVENT = {
  slug: "3-months-weight-loss-evening-batch",
  title: "3 Months Weight Loss Transformation (Evening Batch)",
  titleKn: "3 ತಿಂಗಳ ತೂಕ ಇಳಿಸುವ ವಿಶೇಷ ಸಂಜೆ ಬ್ಯಾಚ್",
  badge: "EVENING SPECIAL BATCH · 3 MONTHS",
  badgeKn: "ಸಂಜೆ ವಿಶೇಷ ಬ್ಯಾಚ್ · 3 ತಿಂಗಳು",
  eventDateLabel: "3 Months Evening Program",
  startDate: new Date("2026-12-10T13:00:00.000Z"),
  endDate: new Date("2027-03-10T14:00:00.000Z"),
  duration: "3 Months · Mon – Fri (6:30 – 7:30 PM)",
  ageLimit: "",
  accessLabel: "Zoom Live",
  altAccessOptions: [],
  timingSlot: "6:30 PM – 7:30 PM IST (Mon – Fri)",
  slots: ["6:30 PM – 7:30 PM IST (Mon – Fri)"],
  price: 1500,
  monthlyPrice: 500,
  monthlyPriceLabel: "Monthly Info",
  memberPrice: 0,
  originalPrice: 2100,
  paymentNote:
    "One-time payment of ₹1,500 for all 3 months (just ₹500/month!) — Evening Mon–Fri Zoom Live + Diet Chart + Personal Guidance, Regular Monitoring, WhatsApp Community & Exciting Prizes Every Month!",
  capacity: 100,
  description:
    "Achieve sustainable, natural weight loss over 3 months with Sushii in our Evening Batch. Includes Monday–Friday evening live sessions (6:30 – 7:30 PM), diet chart, personal guidance, regular monitoring, WhatsApp community, and exciting prizes every month!",
  descriptionKn:
    "ಸುಶೀ ಅವರ ಮಾರ್ಗದರ್ಶನದಲ್ಲಿ 3 ತಿಂಗಳ ಕಾಲ ನೈಸರ್ಗಿಕ ತೂಕ ಇಳಿಸುವ ವಿಶೇಷ ಸಂಜೆ ಬ್ಯಾಚ್. ಸೋಮವಾರದಿಂದ ಶುಕ್ರವಾರ ಸಂಜೆ 6:30–7:30 ಜೂಮ್ ತರಗತಿಗಳು, ಆಹಾರ ಪಟ್ಟಿ (Diet Chart), ವೈಯಕ್ತಿಕ ಮಾರ್ಗದರ್ಶನ, ನಿಯಮಿತ ಮೇಲ್ವಿಚಾರಣೆ, ವಾಟ್ಸಾಪ್ ಸಮುದಾಯ ಮತ್ತು ಪ್ರತಿ ತಿಂಗಳು ಆಕರ್ಷಕ ಬಹುಮಾನಗಳು!",
  highlights: [
    "Diet Chart Provided & Regular Monitoring",
    "Personal Guidance & WhatsApp Community",
    "Evening 6:30 – 7:30 PM (Monday to Friday)",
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
    const created = await SpecialEvent.findOneAndUpdate(
      { slug: WEIGHT_LOSS_EVENING_EVENT.slug },
      { $set: WEIGHT_LOSS_EVENING_EVENT },
      { upsert: true, new: true, runValidators: true }
    );
    console.log(
      "✅ Upserted Evening Special Event:",
      created.title,
      "| Price: ₹" + created.price,
      "| Capacity:",
      created.capacity,
      "| Timing:",
      created.timingSlot
    );
  } catch (err) {
    console.error("❌ Failed to upsert Evening Special Event:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
