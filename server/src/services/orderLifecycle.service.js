import mongoose from 'mongoose';
import Order from '../models/Order.js';
import { quoteProduct } from './flashSale.service.js';
import Product from '../models/Product.js';
import { jobFields } from './orderJobConfig.js';

const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const shippingCost = (subtotal) =>
  process.env.ENFORCE_SHIPPING_FEE === 'true' && subtotal < 99900 ? 9900 : 0;

// Combine repeated lines before validating stock. A fixed order also gives
// competing transactions the same order of writes across multiple products.
export function normalizeItems(items) {
  if (!Array.isArray(items) || !items.length) {
    throw error(400, 'Cart must contain at least one item.');
  }
  const quantities = new Map();
  for (const line of items) {
    if (typeof line?.productId !== 'string' || !mongoose.isObjectIdOrHexString(line.productId)) {
      throw error(400, 'Invalid product ID.');
    }
    const id = line.productId.toLowerCase();
    const qty = line.quantity;
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      throw error(400, 'Quantity must be a positive whole number.');
    }
    const total = (quantities.get(id) || 0) + qty;
    if (!Number.isSafeInteger(total)) throw error(400, 'Quantity is too large.');
    quantities.set(id, total);
  }
  return [...quantities.keys()].sort().map(productId => ({
    productId, quantity: quantities.get(productId),
  }));
}

function normalizeCheckout(body) {
  const { paymentMethod = 'razorpay', demoPaymentMethod, shippingAddress } = body;
  if (!['razorpay', 'cod', 'demo'].includes(paymentMethod)) {
    throw error(400, 'Invalid payment method.');
  }
  if (paymentMethod === 'demo' && !['card', 'netbanking', 'wallet'].includes(demoPaymentMethod)) {
    throw error(400, 'Invalid demo payment method.');
  }
  const address = { country: 'India' };
  for (const field of ['fullName', 'phone', 'street', 'city', 'state', 'postalCode']) {
    if (typeof shippingAddress?.[field] !== 'string' || !shippingAddress[field].trim()) {
      throw error(400, 'Please provide all required shipping address fields.');
    }
    address[field] = shippingAddress[field].trim();
  }
  return {
    items: normalizeItems(body.items),
    shippingAddress: address,
    paymentMethod,
    demoPaymentMethod: paymentMethod === 'demo' ? demoPaymentMethod : null,
  };
}

function replay(order, request) {
  const original = normalizeCheckout({
    items: order.orderItems.map(item => ({
      productId: String(item.product), quantity: item.quantity,
    })),
    shippingAddress: order.shippingAddress,
    paymentMethod: order.paymentMethod,
    demoPaymentMethod: order.demoPaymentMethod,
  });
  if (JSON.stringify(original) !== JSON.stringify(request)) {
    throw error(409, 'This checkout already placed a different order. Check Your Orders before starting a new cart.');
  }
  return { order, created: false };
}

export async function placeOrder(user, checkoutKey, body) {
  if (typeof checkoutKey !== 'string' || !/^[A-Za-z0-9_:-]{1,128}$/.test(checkoutKey)) {
    throw error(400, 'A valid Idempotency-Key is required. Refresh the checkout page and try again.');
  }
  const request = normalizeCheckout(body);
  const identity = { user, checkoutKey };
  // The cart price is a precondition, never the source of the charge.
  const expected = new Map();
  for (const { productId, expectedPricePaise } of body.items) {
    if (expectedPricePaise === undefined) continue;
    const id = productId.toLowerCase();
    if (!Number.isSafeInteger(expectedPricePaise) || expectedPricePaise < 100 ||
        (expected.has(id) && expected.get(id) !== expectedPricePaise)) {
      throw error(400, 'Invalid or conflicting cart prices.');
    }
    expected.set(id, expectedPricePaise);
  }
  // Wait for the partial unique index even on a cold deployment.
  await Order.init();
  await releaseExpired();
  try {
    return await mongoose.connection.transaction(async session => {
      const existing = await Order.findOne(identity).session(session);
      if (existing) return replay(existing, request);

      const orderItems = [];
      let subtotalPaise = 0;
      for (const { productId, quantity } of request.items) {
        const current = await Product.findOne({ _id: productId, isActive: true }).session(session).lean();
        const product = current && quoteProduct(current);
        if (product && expected.has(productId) && expected.get(productId) !== product.pricePaise) {
          throw error(409, 'The price changed. Return to your cart and review the new price.');
        }
        if (!product || product.stock < quantity) {
          throw error(409, 'An item is unavailable or has insufficient stock. Please refresh your cart.');
        }
        // Both counters belong to one document. A conflicting launch, stop or
        // checkout restarts this transaction and recomputes the entire quote.
        const sale = product.flashSale?.remaining > 0 ? product.flashSale : null;
        const reserved = await Product.updateOne({
          _id: productId, isActive: true, stock: { $gte: quantity },
          ...(sale && {
            'flashSale._id': sale._id, 'flashSale.remaining': { $gte: quantity },
            'flashSale.endsAt': { $gt: new Date() },
          }),
        }, { $inc: { stock: -quantity, ...(sale && { 'flashSale.remaining': -quantity }) } }, { session });
        if (!reserved.matchedCount) {
          throw error(409, 'An item is unavailable or has insufficient stock. Please refresh your cart.');
        }
        const lineTotalPaise = product.pricePaise * quantity;
        subtotalPaise += lineTotalPaise;
        if (!Number.isSafeInteger(subtotalPaise)) throw error(400, 'Order total is too large.');
        orderItems.push({
          product: product._id, name: product.name, imageUrl: product.imageUrl,
          quantity, pricePaise: product.pricePaise, lineTotalPaise,
          ...(sale && { flashSaleId: sale._id }),
        });
      }
      const shippingPaise = shippingCost(subtotalPaise);
      const [order] = await Order.create([{
        ...identity, orderItems, subtotalPaise, shippingPaise,
        ...(request.paymentMethod !== 'cod' && orderItems.some(line => line.flashSaleId) &&
          { reservationExpiresAt: new Date(Date.now() + 15 * 60000) }),
        totalAmountPaise: subtotalPaise + shippingPaise,
        shippingAddress: request.shippingAddress,
        paymentMethod: request.paymentMethod,
        ...(request.paymentMethod === 'cod' && jobFields()),
        demoPaymentMethod: request.demoPaymentMethod,
      }], { session });
      // Use the same public projection as replays (exclude internal fields).
      return { order: await Order.findById(order._id).session(session), created: true };
    });
  } catch (err) {
    // Disjoint carts can race on the same key without writing the same SKU.
    // The losing transaction has already rolled back all of its stock changes.
    if (err.code === 11000) {
      const winner = await Order.findOne(identity);
      if (winner) return replay(winner, request);
    }
    throw err;
  }
}

const nextStates = {
  placed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

// All cancellation paths, including admin and maintenance, use one transaction.
// A write conflict restarts the callback with the latest payment and shipment.
export async function changeStatus(id, status, ownerId, expiryCutoff) {
  return mongoose.connection.transaction(async session => {
    const order = await Order.findById(id).session(session);
    if (!order) throw error(404, 'Order not found.');
    if (ownerId && String(order.user) !== String(ownerId)) {
      throw error(403, 'You cannot change this order.');
    }
    if (expiryCutoff && (!order.reservationExpiresAt || order.reservationExpiresAt > expiryCutoff ||
        order.orderStatus !== 'placed' || order.paymentMethod === 'cod' ||
        order.paymentStatus === 'paid' || order.demoPaymentStatus === 'completed')) return order;
    if (order.orderStatus === status) return order;
    if (order.reservationExpiresAt && status !== 'cancelled') {
      throw error(409, 'Wait for the flash sale payment before processing this order.');
    }
    if (!nextStates[order.orderStatus]?.includes(status)) {
      throw error(400, 'Invalid status transition from ' + order.orderStatus + ' to ' + status + '.');
    }
    if (status === 'cancelled' && order.paymentStatus === 'paid') {
      throw error(409, 'Paid orders require a refund before cancellation.');
    }
    order.orderStatus = status;
    if (status === 'cancelled') order.reservationExpiresAt = undefined;
    await order.save({ session });
    if (status === 'cancelled') {
      for (const item of order.orderItems) {
        const result = await Product.updateOne(
          { _id: item.product }, { $inc: { stock: item.quantity } }, { session }
        );
        if (!result.matchedCount) throw error(409, 'Cannot restore a missing product. Order unchanged.');
        if (item.flashSaleId) {
          await Product.updateOne(
            { _id: item.product, 'flashSale._id': item.flashSaleId },
            { $inc: { 'flashSale.remaining': item.quantity } }, { session }
          );
        }
      }
    }
    return order;
  });
}

// Serverless hosts may pause idle processes. Reclaim expired holds on demand
// before availability/checkout reads and recheck each one inside its transaction.
export async function releaseExpired(filter = {}) {
  const now = new Date();
  const expired = await Order.find({
    ...filter, reservationExpiresAt: { $lte: now }, orderStatus: 'placed',
    paymentMethod: { $in: ['razorpay', 'demo'] }, paymentStatus: { $ne: 'paid' },
    demoPaymentStatus: { $ne: 'completed' },
  }).sort({ reservationExpiresAt: 1 }).limit(10).select('_id').lean();
  for (const { _id } of expired) await changeStatus(_id, 'cancelled', undefined, now);
}
