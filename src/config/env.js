const dotenv = require("dotenv");
const path = require("path");

// Load .env if present
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const isProd = process.env.NODE_ENV === "production";

if (isProd) {
  if (!process.env.MONGODB_URI) {
    throw new Error("❌ MONGODB_URI is required in production environment.");
  }
  if (
    !process.env.JWT_SECRET ||
    process.env.JWT_SECRET === "shash_studios_super_secure_mysuru_secret_key_2026"
  ) {
    throw new Error("❌ A strong custom JWT_SECRET is required in production environment.");
  }
}

const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  PORT: parseInt(process.env.PORT, 10) || 5000,
  MONGODB_URI:
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/shash_studios",
  JWT_SECRET:
    process.env.JWT_SECRET || "shash_studios_super_secure_mysuru_secret_key_2026",
  JWT_EXPIRE: process.env.JWT_EXPIRE || "30d",
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)
    : ["http://localhost:5173", "http://localhost:3000"],
  RATE_LIMIT_WINDOW_MS: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000, // 15 mins
  RATE_LIMIT_MAX: parseInt(process.env.RATE_LIMIT_MAX, 10) || 100,

  // Razorpay Payment Gateway
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || "",
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || "",
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || "",

  // Cloudflare R2 (S3-Compatible Object Storage)
  R2_ACCOUNT_ID: (process.env.R2_ACCOUNT_ID || "").trim(),
  R2_ACCESS_KEY_ID: (process.env.R2_ACCESS_KEY_ID || "").trim(),
  R2_SECRET_ACCESS_KEY: (process.env.R2_SECRET_ACCESS_KEY || "").trim(),
  R2_BUCKET_NAME: (process.env.R2_BUCKET_NAME || "").trim(),
  R2_PUBLIC_URL: (process.env.R2_PUBLIC_URL || "").trim().replace(/\/+$/, "")
};

module.exports = env;
