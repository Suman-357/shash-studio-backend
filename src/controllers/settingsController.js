const SiteSettings = require("../models/SiteSettings");
const ApiResponse = require("../utils/apiResponse");

const getOrCreateSettings = async () => {
  let doc = await SiteSettings.findOne({ key: "global" });
  if (!doc) {
    doc = await SiteSettings.create({ key: "global" });
  }
  return doc;
};

/**
 * @desc    Get global site settings (announcements, contact info, social links)
 * @route   GET /api/v1/settings
 * @access  Public
 */
const getSiteSettings = async (_req, res, next) => {
  try {
    const settings = await getOrCreateSettings();
    return ApiResponse.success(res, settings, "Site settings retrieved successfully");
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update global site settings
 * @route   PUT /api/v1/settings
 * @access  Private (Admin)
 */
const updateSiteSettings = async (req, res, next) => {
  try {
    const settings = await getOrCreateSettings();
    const {
      autoIncludeSpecialEvents,
      announcements,
      whatsappNumber,
      email,
      studioName,
      address,
      mapsUrl,
      instagramUrl,
      youtubeUrl
    } = req.body;

    if (autoIncludeSpecialEvents !== undefined) {
      settings.autoIncludeSpecialEvents = Boolean(autoIncludeSpecialEvents);
    }

    if (announcements !== undefined) {
      settings.announcements = Array.isArray(announcements)
        ? announcements.map((a) => String(a).trim()).filter(Boolean)
        : typeof announcements === "string"
          ? announcements
              .split("\n")
              .map((a) => a.trim())
              .filter(Boolean)
          : settings.announcements;
    }

    if (whatsappNumber !== undefined) {
      const cleaned = String(whatsappNumber).replace(/[^0-9]/g, "");
      if (cleaned) settings.whatsappNumber = cleaned;
    }
    if (email !== undefined) settings.email = String(email).trim();
    if (studioName !== undefined) settings.studioName = String(studioName).trim();
    if (address !== undefined) settings.address = String(address).trim();
    if (mapsUrl !== undefined) settings.mapsUrl = String(mapsUrl).trim();
    if (instagramUrl !== undefined) settings.instagramUrl = String(instagramUrl).trim();
    if (youtubeUrl !== undefined) settings.youtubeUrl = String(youtubeUrl).trim();

    await settings.save();
    return ApiResponse.success(res, settings, "Site settings updated successfully");
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSiteSettings,
  updateSiteSettings
};
