import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import WebhookEvent from '../models/WebhookEvent.js';
import { jobFields } from './orderJobConfig.js';

// Both Checkout and webhooks call this after authentication. Check current
// state in the write itself. A late capture only advances "placed" orders.
export async function settlePayment(order, paymentId, signature, session) {
  const paid = await Order.findOneAndUpdate(
    {
      _id: order._id,
      paymentMethod: 'razorpay',
      razorpayOrderId: order.razorpayOrderId,
      totalAmountPaise: order.totalAmountPaise,
      currency: 'INR',
      orderStatus: { $ne: 'cancelled' },
      paymentStatus: { $ne: 'paid' },
    },
    [{ $set: {
      paymentStatus: 'paid',
      reservationExpiresAt: '$$REMOVE',
      paidAt: '$$NOW',
      ...jobFields(),
      razorpayPaymentId: { $literal: paymentId },
      ...(signature && { razorpaySignature: { $literal: signature } }),
      orderStatus: { $cond: [{ $eq: ['$orderStatus', 'placed'] }, 'processing', '$orderStatus'] },
    } }],
    { new: true, session }
  );
  if (paid) return { order: paid, state: 'verified' };

  const current = await Order.findById(order._id, null, { session });
  const samePayment = current?.paymentStatus === 'paid' &&
    current.orderStatus !== 'cancelled' &&
    current.razorpayOrderId === order.razorpayOrderId &&
    current.razorpayPaymentId === paymentId;
  return { order: current, state: samePayment ? 'already_paid' : 'conflict' };
}

export function matchesCapture(payment, order) {
  return payment?.status === 'captured' && payment.captured !== false &&
    typeof payment.id === 'string' && Boolean(payment.id.trim()) &&
    payment.order_id === order.razorpayOrderId &&
    payment.amount === order.totalAmountPaise && payment.currency === 'INR';
}

export async function recordWebhook({ headers, rawBody, body }) {
  const eventId = headers['x-razorpay-event-id']?.trim() ||
    'body_' + createHash('sha256').update(rawBody).digest('hex');
  const eventType = body.event || 'unknown';
  const payment = body.payload?.payment?.entity;
  const gatewayOrder = body.payload?.order?.entity;
  const razorpayOrderId = payment?.order_id;
  const razorpayPaymentId = payment?.id;
  const capture = ['payment.captured', 'order.paid'].includes(eventType);

  await WebhookEvent.init();
  try {
    return await mongoose.connection.transaction(async session => {
      if (await WebhookEvent.findOne({ eventId }, null, { session })) return { duplicate: true };

      let order;
      let state = 'ignored';
      let notes = capture ? 'Incomplete payment details' : 'No settlement for this event';
      if (capture && typeof razorpayOrderId === 'string' && razorpayOrderId) {
        order = await Order.findOne({ razorpayOrderId, paymentMethod: 'razorpay' }, null, { session });
        if (!order) {
          // The gateway can deliver before the initialization write commits.
          // Leave the event unclaimed so a subsequent delivery can succeed.
          throw Object.assign(new Error('Payment order is not available yet.'), { statusCode: 503 });
        }
        if (!matchesCapture(payment, order) || (gatewayOrder && (
          gatewayOrder.id !== razorpayOrderId || gatewayOrder.status !== 'paid' ||
          gatewayOrder.amount !== order.totalAmountPaise || gatewayOrder.currency !== 'INR'
        ))) {
          notes = 'Payment details do not match the order. Review required.';
        } else {
          const result = await settlePayment(order, razorpayPaymentId, null, session);
          state = result.state;
          notes = state === 'conflict'
            ? 'Capture after cancellation or conflicting payment. Reconcile manually.'
            : state;
        }
      }

      const accepted = state === 'verified' || state === 'already_paid';
      await WebhookEvent.create([{
        eventId, eventType, order: order?._id,
        razorpayOrderId, razorpayPaymentId,
        status: accepted ? 'processed' : 'ignored',
        processingNotes: notes,
      }], { session });
      return { orderId: accepted ? order._id : null };
    });
  } catch (err) {
    // Another transaction may have committed the same event while we waited.
    if (err.code === 11000 && await WebhookEvent.exists({ eventId })) return { duplicate: true };
    throw err;
  }
}
