const mongoose = require("mongoose");

const galleryPhotoSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Photo title is required"],
      trim: true,
      maxlength: 140
    },
    titleKn: {
      type: String,
      trim: true,
      default: ""
    },
    tag: {
      type: String,
      trim: true,
      default: "SHASH Studios"
    },
    tagKn: {
      type: String,
      trim: true,
      default: ""
    },
    placement: {
      type: String,
      enum: ["hero", "studio"],
      default: "studio",
      index: true
    },
    imageUrl: {
      type: String,
      required: [true, "Image URL is required"],
      trim: true
    },
    objectPosition: {
      type: String,
      trim: true,
      default: "center 50%"
    },
    order: {
      type: Number,
      default: 0,
      index: true
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true
    }
  },
  { timestamps: true }
);

const GalleryPhoto = mongoose.model("GalleryPhoto", galleryPhotoSchema);

module.exports = GalleryPhoto;
