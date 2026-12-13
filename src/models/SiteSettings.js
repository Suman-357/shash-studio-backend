const mongoose = require("mongoose");

const DEFAULT_ANNOUNCEMENTS = [
  "Welcome to SHASH Studios · Live Online Batches on Zoom",
  "New: Handcrafted Mysuru Organic Cotton Yoga Mats (Pink Kshama & Yellow Mahi) · Available Now!",
  "Taught in Kannada (ಕನ್ನಡ) & English",
  "Mysore Ashtanga, Strength Training, Kids Yoga & Ladies Batch",
  "“ಉಸಿರಾಡಿ. ಚಲಿಸಿ. ಗುಣಮುಖರಾಗಿ.” · Breathe. Move. Heal."
];

const siteSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      unique: true,
      default: "global",
      index: true
    },
    autoIncludeSpecialEvents: {
      type: Boolean,
      default: true
    },
    announcements: {
      type: [String],
      default: DEFAULT_ANNOUNCEMENTS
    },
    whatsappNumber: {
      type: String,
      trim: true,
      default: "917676405895"
    },
    email: {
      type: String,
      trim: true,
      default: "shashstudios@gmail.com"
    },
    studioName: {
      type: String,
      trim: true,
      default: "Shash Studios"
    },
    address: {
      type: String,
      trim: true,
      default: "#1932, Akbar Road, O.K. Street, Mandi Mohalla, Mysore - 570001"
    },
    mapsUrl: {
      type: String,
      trim: true,
      default: "https://www.google.com/maps/dir/?api=1&destination=12.3162,76.6540"
    },
    instagramUrl: {
      type: String,
      trim: true,
      default: "https://www.instagram.com/sushiidays/"
    },
    youtubeUrl: {
      type: String,
      trim: true,
      default: "https://www.youtube.com/@sushiidays"
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("SiteSettings", siteSettingsSchema);
