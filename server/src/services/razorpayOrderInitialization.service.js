import crypto from 'crypto';

// A lock prevents two serverless invocations from creating separate gateway
// orders for one ShopSphere order. It is deliberately short-lived so an
// interrupted function invocation cannot block payment indefinitely.
export const RAZORPAY_INITIALIZATION_LOCK_TTL_MS = 60_000;

const MAX_GATEWAY_ERROR_TEXT_LENGTH = 300;

const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const sanitizeGatewayErrorText = (value, maxLength = MAX_GATEWAY_ERROR_TEXT_LENGTH) => {
  if (typeof value !== 'string') return '';

  return value
    .replace(/https?:\/\/[^\s/:@]+:[^\s@]+@/gi, 'https://[REDACTED]@')
    .replace(/\brzp_(?:test|live)_[A-Za-z0-9_]+\b/g, '[REDACTED_KEY_ID]')
    .replace(
      /\b((?:key_secret|authorization|password)\s*[:=])\s*[^\s,;]+/gi,
      '$1[REDACTED]'
    )
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[REDACTED_CARD]')
    .trim()
    .slice(0, maxLength);
};

/**
 * Razorpay's SDK rejects API errors as { statusCode, error }, rather than an
 * Error instance. Extract only fields useful for diagnostics and redact text
 * defensively before it reaches logs or an HTTP response.
 */
export const getSafeRazorpayErrorDetails = (sdkError) => {
  const gatewayError = isPlainObject(sdkError?.error) ? sdkError.error : {};
  const statusCode = Number.isInteger(sdkError?.statusCode)
    ? sdkError.statusCode
    : null;

  return {
    statusCode,
    code: sanitizeGatewayErrorText(gatewayError.code, 100),
    description: sanitizeGatewayErrorText(
      gatewayError.description || sdkError?.message
    ),
    reason: sanitizeGatewayErrorText(gatewayError.reason, 100),
  };
};

export const isValidRazorpayOrderId = (value) =>
  typeof value === 'string' &&
  /^order_(?!test_)[A-Za-z0-9]+$/.test(value);

export const buildRazorpayReceipt = (mongoOrderId) => {
  const normalizedId = String(mongoOrderId || '');

  if (!/^[a-f\d]{24}$/i.test(normalizedId)) {
    throw new Error('Cannot create a Razorpay receipt for an invalid order ID.');
  }

  const receipt = `receipt_${normalizedId}`;
  if (receipt.length > 40) {
    throw new Error('Razorpay receipt exceeds the 40-character limit.');
  }

  return receipt;
};

const buildLegacyRazorpayReceipt = (mongoOrderId) =>
  `receipt_${String(mongoOrderId).slice(-8)}`;

const paymentStillNeedsGatewayOrderFilter = {
  $or: [
    { razorpayOrderId: { $exists: false } },
    { razorpayOrderId: null },
    { razorpayOrderId: '' },
    { razorpayOrderId: /^order_test_/ },
  ],
};

const lockAvailableFilter = (now) => ({
  $or: [
    { razorpayOrderInitializationLock: { $exists: false } },
    { razorpayOrderInitializationLock: null },
    { razorpayOrderInitializationLockExpiresAt: { $lte: now } },
  ],
});

const orderCanBePaidFilter = (orderId) => ({
  _id: orderId,
  paymentStatus: { $ne: 'paid' },
  orderStatus: { $ne: 'cancelled' },
});

const clearLockUpdate = {
  $unset: {
    razorpayOrderInitializationLock: 1,
    razorpayOrderInitializationLockExpiresAt: 1,
  },
};

const findGatewayOrderByReceipt = async ({
  razorpay,
  receipt,
  mongoOrderId,
  requireMongoOrderMatch = false,
}) => {
  const response = await razorpay.orders.all({ receipt });
  const matches = Array.isArray(response?.items) ? response.items : [];
  const exactMatch = matches.find(
    (gatewayOrder) =>
      gatewayOrder?.receipt === receipt &&
      isValidRazorpayOrderId(gatewayOrder?.id) &&
      (!requireMongoOrderMatch ||
        String(gatewayOrder?.notes?.mongoOrderId || '') === mongoOrderId)
  );

  return exactMatch?.id || null;
};

const attachGatewayOrder = async ({
  OrderModel,
  orderId,
  lockToken,
  razorpayOrderId,
}) =>
  OrderModel.findOneAndUpdate(
    {
      ...orderCanBePaidFilter(orderId),
      razorpayOrderInitializationLock: lockToken,
    },
    {
      $set: { razorpayOrderId },
      ...clearLockUpdate,
    },
    { new: true }
  );

/**
 * Creates or reuses the one Razorpay order tied to a ShopSphere order.
 *
 * The database lock is acquired before any gateway request. A retry that finds
 * an active lock returns "in_progress"; a retry after a function interruption
 * looks up the deterministic receipt before attempting another create call.
 */
export const initializeRazorpayOrder = async ({
  order,
  OrderModel,
  razorpay,
  userEmail,
  now = () => new Date(),
  createLockToken = () => crypto.randomUUID(),
}) => {
  const orderId = order._id.toString();
  const lockToken = createLockToken();
  const claimedAt = now();
  const lockExpiresAt = new Date(
    claimedAt.getTime() + RAZORPAY_INITIALIZATION_LOCK_TTL_MS
  );

  const lockedOrder = await OrderModel.findOneAndUpdate(
    {
      ...orderCanBePaidFilter(order._id),
      $and: [
        paymentStillNeedsGatewayOrderFilter,
        lockAvailableFilter(claimedAt),
      ],
    },
    {
      $set: {
        razorpayOrderInitializationLock: lockToken,
        razorpayOrderInitializationLockExpiresAt: lockExpiresAt,
      },
    },
    { new: true }
  );

  if (!lockedOrder) {
    const latestOrder = await OrderModel.findById(order._id);

    if (!latestOrder || latestOrder.paymentStatus === 'paid' || latestOrder.orderStatus === 'cancelled') {
      return { state: 'unavailable', order: latestOrder || null };
    }

    if (isValidRazorpayOrderId(latestOrder.razorpayOrderId)) {
      return {
        state: 'existing',
        order: latestOrder,
        razorpayOrderId: latestOrder.razorpayOrderId,
      };
    }

    return { state: 'in_progress', order: latestOrder };
  }

  const receipt = buildRazorpayReceipt(orderId);
  const receiptsToCheck = [receipt];
  const legacyReceipt = buildLegacyRazorpayReceipt(orderId);
  if (legacyReceipt !== receipt) {
    receiptsToCheck.push(legacyReceipt);
  }

  try {
    // A prior invocation can reach Razorpay and terminate before saving the
    // gateway ID. Recover that order by receipt instead of creating another.
    let razorpayOrderId = null;
    for (const candidateReceipt of receiptsToCheck) {
      razorpayOrderId = await findGatewayOrderByReceipt({
        razorpay,
        receipt: candidateReceipt,
        mongoOrderId: orderId,
        // The old receipt used only eight ObjectId characters. Require its
        // stored MongoDB note as an extra guard before reusing it.
        requireMongoOrderMatch: candidateReceipt === legacyReceipt,
      });
      if (razorpayOrderId) break;
    }

    let state = 'recovered';
    if (!razorpayOrderId) {
      const createdOrder = await razorpay.orders.create({
        amount: lockedOrder.totalAmountPaise,
        currency: 'INR',
        receipt,
        notes: {
          mongoOrderId: orderId,
          userEmail,
        },
      });
      razorpayOrderId = createdOrder?.id;
      state = 'created';
    }

    if (!isValidRazorpayOrderId(razorpayOrderId)) {
      throw new Error('Razorpay did not return a valid order ID.');
    }

    const savedOrder = await attachGatewayOrder({
      OrderModel,
      orderId: order._id,
      lockToken,
      razorpayOrderId,
    });

    if (savedOrder) {
      return { state, order: savedOrder, razorpayOrderId };
    }

    // Do not overwrite another invocation's valid gateway ID if this
    // invocation lost its lock while it was awaiting Razorpay.
    const latestOrder = await OrderModel.findById(order._id);
    if (latestOrder && latestOrder.paymentStatus !== 'paid' && latestOrder.orderStatus !== 'cancelled' &&
        isValidRazorpayOrderId(latestOrder.razorpayOrderId)) {
      return {
        state: 'existing',
        order: latestOrder,
        razorpayOrderId: latestOrder.razorpayOrderId,
      };
    }

    // The order may have been paid or cancelled while the gateway request was
    // in flight. Release only our own lock before telling the caller to
    // refresh, so this state cannot hold later attempts unnecessarily.
    await OrderModel.updateOne(
      { _id: order._id, razorpayOrderInitializationLock: lockToken },
      clearLockUpdate
    );
    return { state: 'unavailable', order: latestOrder || null };
  } catch (error) {
    // Only the invocation that owns the lock can remove it.
    await OrderModel.updateOne(
      { _id: order._id, razorpayOrderInitializationLock: lockToken },
      clearLockUpdate
    );
    throw error;
  }
};
