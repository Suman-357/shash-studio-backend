const mongoose = require("mongoose");

const billingHistoryItemSchema = new mongoose.Schema(
  {
    razorpayPaymentId: {
      type: String,
      required: true,
      trim: true
    },
    invoiceId: {
      type: String,
      trim: true,
      default: ""
    },
    amount: {
      type: Number,
      required: true,
      min: 0
    },
    currency: {
      type: String,
      default: "INR"
    },
    status: {
      type: String,
      enum: ["captured", "failed", "refunded"],
      default: "captured"
    },
    method: {
      type: String,
      trim: true,
      default: ""
    },
    paidAt: {
      type: Date,
      default: Date.now
    }
  },
  { _id: false }
);

const subscriptionSchema = new mongoose.Schema(
  {
    subscriptionCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      index: true
    },
    registrationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Registration",
      required: true,
      index: true
    },
    bookingId: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true
    },
    // Student info snapshot
    fullName: {
      type: String,
      required: true,
      trim: true
    },
    whatsapp: {
      type: String,
      required: true,
      trim: true,
      index: true
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: ""
    },
    // Target batch or special event
    targetType: {
      type: String,
      enum: ["batch", "special_event"],
      required: true,
      index: true
    },
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Batch",
      default: null,
      index: true
    },
    workshopId: {
      type: String,
      trim: true,
      default: ""
    },
    specialEventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SpecialEvent",
      default: null,
      index: true
    },
    itemTitle: {
      type: String,
      required: true,
      trim: true
    },
    slot: {
      type: String,
      trim: true,
      default: ""
    },
    // Razorpay subscription identifiers
    razorpayPlanId: {
      type: String,
      required: true,
      trim: true,
      index: true
    },
    razorpaySubscriptionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true
    },
    shortUrl: {
      type: String,
      trim: true,
      default: ""
    },
    // Plan snapshot at time of subscription
    amount: {
      type: Number,
      required: true,
      min: 1
    },
    currency: {
      type: String,
      default: "INR"
    },
    period: {
      type: String,
      enum: ["weekly", "monthly", "yearly"],
      default: "monthly"
    },
    interval: {
      type: Number,
      default: 1,
      min: 1
    },
    totalCycles: {
      type: Number,
      default: 12,
      min: 1
    },
    paidCount: {
      type: Number,
      default: 0,
      min: 0
    },
    // Lifecycle status (mirrors Razorpay subscription states)
    status: {
      type: String,
      enum: [
        "created",
        "authenticated",
        "active",
        "pending",
        "halted",
        "paused",
        "cancelled",
        "completed"
      ],
      default: "created",
      index: true
    },
    // Billing cycle dates
    currentStart: {
      type: Date,
      default: null
    },
    currentEnd: {
      type: Date,
      default: null
    },
    nextChargeAt: {
      type: Date,
      default: null
    },
    pausedAt: {
      type: Date,
      default: null
    },
    cancelledAt: {
      type: Date,
      default: null
    },
    cancelAtCycleEnd: {
      type: Boolean,
      default: false
    },
    // Renewal payment ledger
    billingHistory: {
      type: [billingHistoryItemSchema],
      default: []
    }
  },
  {
    timestamps: true
  }
);

// Auto-generate human-readable subscriptionCode if absent
subscriptionSchema.pre("validate", function (next) {
  if (!this.subscriptionCode) {
    const randomCode = Math.floor(100000 + Math.random() * 900000);
    this.subscriptionCode = `SHASH-SUB-${randomCode}`;
  }
  next();
});

const Subscription = mongoose.model("Subscription", subscriptionSchema);

module.exports = Subscription;
