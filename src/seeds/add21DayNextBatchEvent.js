const mongoose = require("mongoose");
const env = require("../config/env");
const SpecialEvent = require("../models/SpecialEvent");

const CHALLENGE_21_NEXT_BATCH = {
  slug: "21-days-yoga-challenge-next-batch",
  title: "21 Days Yoga Challenge",
  titleKn: "21 ದಿನಗಳ ಯೋಗ ಚಾಲೆಂಜ್ · ಮುಂದಿನ ಬ್ಯಾಚ್",
  badge: "NEXT BATCH · REGISTER SOON",
  badgeKn: "ಮುಂದಿನ ಬ್ಯಾಚ್ · ಶೀಘ್ರದಲ್ಲೇ ನೋಂದಾಯಿಸಿ",
  eventDateLabel: "Starts 11th Jan 2027 · Register Soon",
  startDate: new Date("2027-01-11T00:00:00.000Z"),
  endDate: new Date("2027-01-31T01:00:00.000Z"),
  duration: "21 Days · 60 Mins Daily",
  ageLimit: "",
  accessLabel: "Zoom Live",
  altAccessOptions: [
    {
      platform: "youtube",
      label: "YouTube Membership",
      price: 179,
      url: "https://www.youtube.com/@sushiidays",
      note: "Join via @sushiidays YouTube Channel Membership"
    },
    {
      platform: "instagram",
      label: "Instagram Subscribers",
      price: 45,
      url: "https://www.instagram.com/sushiidays/",
      note: "Join via @sushiidays Instagram Subscription"
    }
  ],
  timingSlot: "4:30 – 5:30 AM IST",
  slots: ["4:30 – 5:30 AM IST"],
  price: 699,
  monthlyPrice: 0,
  memberPrice: 0,
  originalPrice: 999,
  paymentNote:
    "This 21 days batch is one-time payment for whole 21 days (Zoom live class + access to WhatsApp group)",
  capacity: 50,
  description:
    "Reserve your seat early for the next 21 Days Yoga Challenge batch! Build strength, flexibility, mindful breathing, and lasting morning consistency live on Zoom with Sushii in Kannada & English.",
  descriptionKn:
    "ಮುಂದಿನ 21 ದಿನಗಳ ಯೋಗ ಚಾಲೆಂಜ್ ಬ್ಯಾಚ್‌ಗೆ ಈಗಲೇ ನಿಮ್ಮ ಸೀಟ್ ಕಾಯ್ದಿರಿಸಿ! ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಸುಶೀ ಅವರೊಂದಿಗೆ ಜೂಮ್ ಮೂಲಕ ನೇರ ಬೆಳಿಗ್ಗಿನ ತರಗತಿಗಳು.",
  highlights: [
    "21 Days Interactive Zoom Live Sessions with Sushii",
    "Bilingual Instruction in Kannada & English",
    "24-Hour Class Replays & WhatsApp Community",
    "Limited Seats · Register Early to Lock Your Spot"
  ],
  instructorName: "Sushii",
  image: "challenge-21",
  gallery: [],
  status: "open",
  isFeatured: true,
  isActive: true
};

async function run() {
  try {
    await mongoose.connect(env.MONGODB_URI);
    const created = await SpecialEvent.findOneAndUpdate(
      { slug: CHALLENGE_21_NEXT_BATCH.slug },
      { $set: CHALLENGE_21_NEXT_BATCH },
      { upsert: true, new: true, runValidators: true }
    );
    console.log(
      "✅ Upserted Special Event:",
      created.title,
      "| Label:",
      created.eventDateLabel,
      "| Price: ₹" + created.price,
      "| Timing:",
      created.timingSlot
    );
  } catch (err) {
    console.error("❌ Failed to upsert 21-Day Next Batch Event:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

run();
