const { S3Client, PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const crypto = require("crypto");
const path = require("path");
const env = require("../config/env");

let s3Client = null;

const isR2Configured = () => {
  return Boolean(
    env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET_NAME &&
      env.R2_PUBLIC_URL
  );
};

const getR2Client = () => {
  if (!isR2Configured()) {
    throw new Error(
      "Cloudflare R2 is not configured. Please set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_URL in backend/.env."
    );
  }
  if (!s3Client) {
    s3Client = new S3Client({
      region: "auto",
      endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY
      }
    });
  }
  return s3Client;
};

const ALLOWED_FOLDERS = new Set(["products", "special-events", "batches", "general"]);

const sanitizeFolder = (folder) => {
  const clean = String(folder || "general")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "");
  return ALLOWED_FOLDERS.has(clean) ? clean : "general";
};

const sanitizeFilename = (originalName = "image.jpg") => {
  const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, "") || ".jpg";
  const base = path
    .basename(originalName, path.extname(originalName))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${base || "media"}${ext}`;
};

/**
 * Upload a file buffer to Cloudflare R2 and return its public CDN URL and object key.
 */
const uploadToR2 = async ({ buffer, mimeType, folder = "general", originalName = "image.jpg" }) => {
  const client = getR2Client();
  const safeFolder = sanitizeFolder(folder);
  const safeName = sanitizeFilename(originalName);
  const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const key = `${safeFolder}/${uniqueSuffix}-${safeName}`;

  await client.send(
    new PutObjectCommand({
      Bucket: env.R2_BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
      CacheControl: "public, max-age=31536000, immutable"
    })
  );

  const url = `${env.R2_PUBLIC_URL}/${key}`;
  return { key, url };
};

/**
 * Extract the R2 object key from a full R2 public URL or raw key.
 */
const extractR2Key = (keyOrUrl) => {
  if (!keyOrUrl || typeof keyOrUrl !== "string") return "";
  const trimmed = keyOrUrl.trim();
  if (env.R2_PUBLIC_URL && trimmed.startsWith(`${env.R2_PUBLIC_URL}/`)) {
    return trimmed.slice(env.R2_PUBLIC_URL.length + 1);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return "";
  }
  return trimmed.replace(/^\/+/, "");
};

/**
 * Delete an object from Cloudflare R2 by key or public URL.
 */
const deleteFromR2 = async (keyOrUrl) => {
  const key = extractR2Key(keyOrUrl);
  if (!key) return { deleted: false, key: "" };

  const client = getR2Client();
  await client.send(
    new DeleteObjectCommand({
      Bucket: env.R2_BUCKET_NAME,
      Key: key
    })
  );
  return { deleted: true, key };
};

module.exports = {
  isR2Configured,
  uploadToR2,
  deleteFromR2,
  extractR2Key
};
