
import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required'],
    },
    name: {
      type: String,
      required: [true, 'Product name snapshot is required'],
      trim: true,
    },
    imageUrl: {
      type: String,
      required: true,
    },
    quantity: {
      type: Number,
      required: [true, 'Item quantity is required'],
      min: [1, 'Quantity must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: '{VALUE} is not an integer quantity',
      },
    },
    pricePaise: {
      type: Number,
      required: [true, 'Unit price in paise is required'],
      min: [0, 'Price cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: '{VALUE} is not an integer price in paise',
      },
    },
    flashSaleId: mongoose.Schema.Types.ObjectId,
    lineTotalPaise: {
      type: Number,
      required: true,
      min: [0, 'Line total cannot be negative'],
    },
  },
  { _id: false }
);

const shippingAddressSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'Full name for delivery is required'],
      trim: true,
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      match: [/^[6-9]\d{9}$/, 'Please enter a valid 10-digit Indian mobile number'],
    },
    street: {
      type: String,
      required: [true, 'Street address is required'],
      trim: true,
    },
    city: {
      type: String,
      required: [true, 'City is required'],
      trim: true,
    },
    state: {
      type: String,
      required: [true, 'State is required'],
      trim: true,
    },
    postalCode: {
      type: String,
      required: [true, 'Postal PIN code is required'],
      match: [/^\d{6}$/, 'Please enter a valid 6-digit Indian PIN code'],
    },
    country: {
      type: String,
      default: 'India',
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
      index: true,
    },
    // Indexed for bounded cleanup. A TTL index would delete the order without
    // returning stock and would also lose the checkout replay key.
    reservationExpiresAt: { type: Date, index: true, sparse: true },
    checkoutKey: { type: String, select: false, immutable: true },
    orderItems: {
      type: [orderItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'An order must contain at least one item',
      },
    },
    shippingAddress: {
      type: shippingAddressSchema,
      required: [true, 'Shipping address is required'],
    },
    subtotalPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'subtotalPaise must be an integer',
      },
    },
    shippingPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'shippingPaise must be an integer',
      },
    },
    totalAmountPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'totalAmountPaise must be an integer',
      },
    },
    currency: {
      type: String,
      default: 'INR',
      enum: ['INR'],
    },

    // "demo" is separate from a real Razorpay transaction.
    paymentMethod: {
      type: String,
      enum: ['razorpay', 'cod', 'demo'],
      default: 'razorpay',
      required: true,
    },

    // Used only when paymentMethod is "demo".
    demoPaymentMethod: {
      type: String,
      enum: ['card', 'netbanking', 'wallet', null],
      default: null,
    },

    // Demo completion never means that money was transferred.
    demoPaymentStatus: {
      type: String,
      enum: ['not_started', 'completed'],
      default: 'not_started',
    },

    orderStatus: {
      type: String,
      enum: ['placed', 'processing', 'shipped', 'delivered', 'cancelled'],
      default: 'placed',
      index: true,
    },

    // "paid" is reserved for verified real gateway payments.
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed'],
      default: 'pending',
      index: true,
    },

    razorpayOrderId: {
      type: String,
      sparse: true,
      index: true,
    },
    // Server-side, short-lived lock used only while a Razorpay order is being
    // initialized. select:false keeps this implementation detail out of API
    // order responses and user-visible order history.
    razorpayOrderInitializationLock: {
      type: String,
      select: false,
      index: true,
    },
    razorpayOrderInitializationLockExpiresAt: {
      type: Date,
      select: false,
      index: true,
    },
    razorpayPaymentId: {
      type: String,
      sparse: true,
    },
    razorpaySignature: {
      type: String,
    },
    paidAt: {
      type: Date,
    },

    // Transactional email state is server-only. A leased send attempt makes
    // confirmation delivery safe across concurrent Vercel invocations.
    // A transactional outbox marker, absent from pre-upgrade orders.
    confirmationJobCreatedAt: { type: Date, select: false },
    confirmationJobDeadline: { type: Date, select: false },
    confirmationEmailStatus: {
      type: String,
      enum: ['pending', 'sending', 'sent', 'failed'],
      default: 'pending',
      index: true,
      select: false,
    },
    confirmationEmailAttemptCount: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    confirmationEmailLock: {
      type: String,
      select: false,
      index: true,
    },
    confirmationEmailLockExpiresAt: {
      type: Date,
      select: false,
      index: true,
    },
    confirmationEmailAttemptedAt: {
      type: Date,
      select: false,
    },
    // "sent" records provider acceptance, not a mailbox-delivery guarantee.
    confirmationEmailSentAt: {
      type: Date,
      select: false,
    },
    confirmationEmailProviderMessageId: {
      type: String,
      trim: true,
      select: false,
    },
    confirmationEmailLastErrorCode: {
      type: String,
      trim: true,
      select: false,
    },
    confirmationEmailNextRetryAt: {
      type: Date,
      select: false,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Scoped recovery query; no historical order is backfilled or queued.
orderSchema.index({ confirmationJobDeadline: 1, confirmationEmailStatus: 1 },
  { partialFilterExpression: { confirmationJobCreatedAt: { $exists: true } } });

// Existing orders have no key and remain readable without a backfill.
orderSchema.index(
  { user: 1, checkoutKey: 1 },
  { unique: true, partialFilterExpression: { checkoutKey: { $type: 'string' } } }
);

orderSchema.virtual('totalAmountRupees').get(function () {
  return this.totalAmountPaise / 100;
});

const Order = mongoose.model('Order', orderSchema);

export default Order;
