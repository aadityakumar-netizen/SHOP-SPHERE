import mongoose from 'mongoose';
import Order from '../models/Order.js';
import { settlePayment, matchesCapture, recordWebhook } from '../services/paymentSettlement.service.js';
import { requestOrderConfirmationEmail } from '../services/orderConfirmation.service.js';
import env from '../config/env.js';
import {
  isRazorpayConfigured,
  getRazorpayInstance,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from '../config/razorpay.js';
import {
  getSafeRazorpayErrorDetails,
  initializeRazorpayOrder,
} from '../services/razorpayOrderInitialization.service.js';

async function confirmAfterPayment(orderId, source) {
  try {
    await requestOrderConfirmationEmail({ orderId: String(orderId), source });
  } catch {
    console.error('[ORDER EMAIL] Confirmation failed for order', orderId);
  }
}

const sendRazorpayInitializationResponse = ({
  res,
  order,
  razorpayOrderId,
  user,
  isConfigured,
}) =>
  res.status(200).json({
    success: true,
    keyId: env.RAZORPAY_KEY_ID ? env.RAZORPAY_KEY_ID.trim() : '',
    razorpayOrderId,
    amount: order.totalAmountPaise,
    currency: 'INR',
    orderId: order._id,
    isConfigured,
    customer: {
      name: user.name,
      email: user.email,
      phone: order.shippingAddress.phone,
    },
  });

/**
 * @route   POST /api/v1/payments/create-order
 * @desc    Create a Razorpay order for an existing pending MongoDB order
 * @access  Private (Customer/Admin)
 */
export const createRazorpayOrder = async (req, res, next) => {
  try {
    const { orderId } = req.body;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid orderId is required.',
      });
    }

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found.',
      });
    }


    // Check ownership
    const isOwner = order.user.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not own this order.',
      });
    }

    if (order.paymentMethod !== 'razorpay') {
      return res.status(400).json({ success: false, message: 'This order does not use Razorpay.' });
    }

    if (order.paymentStatus === 'paid') {
      return res.status(400).json({
        success: false,
        message: 'This order is already paid.',
      });
    }

    if (order.orderStatus === 'cancelled') {
      return res.status(400).json({
        success: false,
        message: 'Cannot process payment for a cancelled order.',
      });
    }

    if (order.reservationExpiresAt && order.reservationExpiresAt <= new Date()) {
      return res.status(409).json({ success: false, message: 'This reservation expired. Refresh the order.' });
    }

    // Guard: Prevent accidental switch to Live Mode
    if (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_ID.startsWith('rzp_live_')) {
      console.error('[SECURITY ERROR] Live Mode Key detected! Rejecting payment initiation.');
      return res.status(400).json({
        success: false,
        message: 'Live Mode keys are strictly disabled. ShopSphere must operate in Razorpay Test Mode.',
      });
    }

    let razorpayOrderId;
    let paymentOrder = order;
    const isConfigured = isRazorpayConfigured();

    if (isConfigured) {
      try {
        const razorpay = getRazorpayInstance();
        const initialization = await initializeRazorpayOrder({
          order,
          OrderModel: Order,
          razorpay,
          userEmail: req.user.email,
        });

        if (initialization.state === 'in_progress') {
          return res.status(409).json({
            success: false,
            code: 'PAYMENT_INITIALIZATION_IN_PROGRESS',
            message: 'Payment initialization is already in progress. Please retry shortly.',
          });
        }

        if (initialization.state === 'unavailable') {
          return res.status(409).json({
            success: false,
            code: 'PAYMENT_INITIALIZATION_UNAVAILABLE',
            message: 'Payment initialization could not be completed. Refresh the order and retry.',
          });
        }

        paymentOrder = initialization.order;
        razorpayOrderId = initialization.razorpayOrderId;
        console.log(
          `[RAZORPAY SUCCESS] ${initialization.state} Test Order ${razorpayOrderId} (${paymentOrder.totalAmountPaise} paise)`
        );
      } catch (sdkError) {
        const diagnostic = getSafeRazorpayErrorDetails(sdkError);
        console.error('[RAZORPAY SDK ERROR] Order initialization failed:', {
          orderId: order._id.toString(),
          statusCode: diagnostic.statusCode,
          code: diagnostic.code || 'UNKNOWN_GATEWAY_ERROR',
          description: diagnostic.description || 'No gateway description provided.',
          reason: diagnostic.reason || 'No gateway reason provided.',
        });
        return res.status(502).json({
          success: false,
          code: diagnostic.code || 'RAZORPAY_ORDER_CREATION_FAILED',
          message: 'Razorpay could not initialize this payment. Please retry shortly.',
        });
      }
    } else {
      // Deterministic test order identifier for local simulation when using placeholder credentials
      razorpayOrderId = `order_test_${order._id.toString().slice(-14)}`;
      console.log(`[RAZORPAY TEST] Using local Test Mode order identifier: ${razorpayOrderId} (${order.totalAmountPaise} paise)`);
    }

    // The configured-gateway path persists the ID atomically with its lock.
    // Keep the local placeholder path unchanged for development simulation.
    if (!isConfigured) {
      paymentOrder = await Order.findOneAndUpdate({
        _id: order._id, paymentMethod: 'razorpay',
        orderStatus: { $ne: 'cancelled' }, paymentStatus: { $ne: 'paid' },
        razorpayOrderId: { $in: [null, '', razorpayOrderId] },
      }, { $set: { razorpayOrderId } }, { new: true });
      if (!paymentOrder) {
        return res.status(409).json({ success: false, message: 'Order changed. Refresh before paying.' });
      }
    }

    return sendRazorpayInitializationResponse({
      res,
      order: paymentOrder,
      razorpayOrderId,
      user: req.user,
      isConfigured,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/v1/payments/verify
 * @desc    Verify Razorpay checkout HMAC-SHA256 signature and mark order paid
 * @access  Private (Customer/Admin)
 */
export const verifyPayment = async (req, res, next) => {
  try {
    const { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature } =
      req.body;

    if (![orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature]
      .every(value => typeof value === 'string' && value.trim())) {
      return res.status(400).json({
        success: false,
        verificationStatus: 'failed',
        message:
          'Missing payment verification parameters: orderId, razorpayOrderId, razorpayPaymentId, and razorpaySignature are required.',
      });
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        verificationStatus: 'failed',
        message: 'Invalid orderId format.',
      });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        verificationStatus: 'failed',
        message: 'Order not found.',
      });
    }

    // Check ownership
    const isOwner = order.user.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        verificationStatus: 'failed',
        message: 'Access denied. You do not own this order.',
      });
    }

    if (order.paymentMethod !== 'razorpay' || order.razorpayOrderId !== razorpayOrderId) {
      return res.status(400).json({
        success: false,
        verificationStatus: 'order_mismatch',
        message: 'Payment does not match the saved Razorpay order.',
      });
    }

    // 2. Cryptographic HMAC-SHA256 Signature Verification with timing-safe comparison
    const isSignatureValid = verifyPaymentSignature({
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      secret: env.RAZORPAY_KEY_SECRET,
    });

    if (!isSignatureValid) {
      console.warn(
        `[SECURITY ALERT] Invalid payment signature for order ${orderId} (Razorpay Order: ${razorpayOrderId})`
      );
      return res.status(400).json({
        success: false,
        verificationStatus: 'signature_invalid',
        message: 'Invalid payment signature. Payment verification failed on server.',
      });
    }

    if (order.orderStatus === 'cancelled') {
      return res.status(409).json({
        success: false, message: 'This order was cancelled. Contact support if you were charged.',
      });
    }

    if (order.paymentStatus !== 'paid' && isRazorpayConfigured()) {
      let payment;
      try {
        payment = await getRazorpayInstance().payments.fetch(razorpayPaymentId);
      } catch {
        return res.status(503).json({
          success: false, verificationStatus: 'unavailable',
          message: 'Payment confirmation is temporarily unavailable. Check Your Orders before retrying.',
        });
      }
      if (payment?.id !== razorpayPaymentId || !matchesCapture(payment, order)) {
        return res.status(409).json({
          success: false, verificationStatus: 'unconfirmed',
          message: 'Payment capture could not be confirmed. Check Your Orders before retrying.',
        });
      }
    }

    const result = await settlePayment(order, razorpayPaymentId, razorpaySignature);
    if (result.state === 'conflict') {
      return res.status(409).json({
        success: false, verificationStatus: 'conflict',
        message: 'Payment conflicts with this order. Check Your Orders and contact support.',
      });
    }
    await confirmAfterPayment(order._id, 'razorpay_browser_verification');
    return res.status(200).json({
      success: true,
      verificationStatus: result.state,
      message: result.state === 'already_paid' ? 'Order is already marked as paid (idempotent request).' : 'Payment verified successfully.',
      order: result.order,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/v1/payments/log-failure
 * @desc    Record client-side Razorpay payment failure in safe server diagnostics
 * @access  Private (Customer/Admin)
 */
export const logPaymentFailure = async (req, res, next) => {
  try {
    const {
      orderId,
      razorpayOrderId,
      errorCode,
      errorDescription,
      errorSource,
      errorStep,
      errorReason,
      razorpayPaymentId,
    } = req.body;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid orderId is required for logging payment failure.',
      });
    }

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found.',
      });
    }
    // Security: only the order owner or an administrator may log its failure.
    const isOrderOwner = String(order.user) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isOrderOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to log failure for this order.',
      });
    }


    // Security: Sanitize all inputs to strip out any potential card numbers, CVVs, OTPs, or secrets
    const sanitize = (val) => {
      if (typeof val !== 'string') return '';
      return val
        .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[REDACTED_CARD]')
        .replace(/\b\d{3,4}\b/g, '[REDACTED_CODE]')
        .slice(0, 500);
    };

    const sanitizedCode = sanitize(errorCode) || 'PAYMENT_FAILED';
    const sanitizedDesc = sanitize(errorDescription) || 'Payment was declined or failed in the checkout gateway.';
    const sanitizedSource = sanitize(errorSource) || 'gateway';
    const sanitizedStep = sanitize(errorStep) || 'payment_execution';
    const sanitizedReason = sanitize(errorReason) || 'transaction_declined';

    // Safe server-side diagnostic log (No secrets, no card numbers, no CVVs)
    console.warn('===============================================================');
    console.warn('  [RAZORPAY PAYMENT FAILURE DIAGNOSTIC LOG]');
    console.warn(`  Timestamp       : ${new Date().toISOString()}`);
    console.warn(`  Order ID (Mongo): ${order._id}`);
    console.warn(`  Order Amount    : ${order.totalAmountPaise} paise (₹${(order.totalAmountPaise / 100).toFixed(2)})`);
    console.warn(`  User ID         : ${req.user._id} (${req.user.email})`);
    console.warn(`  Razorpay Order  : ${razorpayOrderId || order.razorpayOrderId || 'N/A'}`);
    console.warn(`  Razorpay Payment: ${razorpayPaymentId || 'N/A'}`);
    console.warn(`  Error Code      : ${sanitizedCode}`);
    console.warn(`  Error Reason    : ${sanitizedReason}`);
    console.warn(`  Error Source    : ${sanitizedSource}`);
    console.warn(`  Error Step      : ${sanitizedStep}`);
    console.warn(`  Description     : ${sanitizedDesc}`);
    console.warn('===============================================================');

    // Generate sanitized, user-friendly error message based on code and reason
    let userMessage = 'Your payment could not be processed. Please check your card or UPI details and try again.';
    if (sanitizedCode === 'BAD_REQUEST_ERROR') {
      userMessage = `Payment request rejected by gateway: ${sanitizedDesc}`;
    } else if (sanitizedCode === 'GATEWAY_ERROR') {
      userMessage = 'Payment processing failed at the bank/gateway. Please retry with another payment method.';
    } else if (sanitizedReason === 'payment_cancelled') {
      userMessage = 'Payment was cancelled. You can retry payment whenever you are ready.';
    }

    res.status(200).json({
      success: true,
      diagnosticLogged: true,
      sanitizedMessage: userMessage,
      code: sanitizedCode,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/v1/payments/webhook
 * @desc    Ingest Razorpay webhooks with raw body verification and deduplication
 * @access  Public (Webhook endpoint verified via HMAC)
 */
export const handleWebhook = async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    if (!signature) {
      return res.status(400).json({
        success: false,
        message: 'Missing x-razorpay-signature header.',
      });
    }

    // Verify webhook signature against raw request body
    const isWebhookValid = verifyWebhookSignature({
      rawBody: req.rawBody,
      signature,
      secret: env.RAZORPAY_WEBHOOK_SECRET,
    });

    if (!isWebhookValid) {
      console.warn('[SECURITY ALERT] Unauthorized webhook delivery attempt.');
      return res.status(400).json({
        success: false,
        message: 'Invalid webhook signature.',
      });
    }

    const result = await recordWebhook(req);
    if (result.orderId) await confirmAfterPayment(result.orderId, 'razorpay_webhook_capture');
    return res.status(200).json({
      success: true,
      received: true,
      message: result.duplicate
        ? 'Event already processed (idempotent duplicate ignored).'
        : 'Webhook processed successfully.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/v1/payments/demo/complete
 * @desc    Complete a demo payment simulation only
 * @access  Private (Customer/Admin)
 */
export const completeDemoPayment = async (req, res, next) => {
  try {
    const { orderId, demoPaymentMethod } = req.body;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid orderId is required.',
      });
    }

    if (!['card', 'netbanking', 'wallet'].includes(demoPaymentMethod)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid demo payment method.',
      });
    }

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found.',
      });
    }

    const isOwner = String(order.user) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not own this order.',
      });
    }

    if (order.orderStatus === 'cancelled') {
      return res.status(400).json({
        success: false,
        message: 'Cannot complete a demo payment for a cancelled order.',
      });
    }

    if (
      order.paymentMethod !== 'demo' ||
      order.demoPaymentMethod !== demoPaymentMethod
    ) {
      return res.status(400).json({
        success: false,
        message: 'The selected demo payment method does not match this order.',
      });
    }

    if (order.paymentStatus === 'paid') {
      return res.status(400).json({
        success: false,
        message: 'This order has already been paid through a verified payment.',
      });
    }

    const completed = await Order.findOneAndUpdate(
      {
        _id: order._id, paymentMethod: 'demo', demoPaymentMethod,
        $or: [{ reservationExpiresAt: null }, { reservationExpiresAt: { $gt: new Date() } }],
        orderStatus: { $ne: 'cancelled' }, paymentStatus: { $ne: 'paid' },
      },
      { $set: { demoPaymentStatus: 'completed' }, $unset: { reservationExpiresAt: 1 } },
      { new: true }
    );
    if (!completed) {
      return res.status(409).json({ success: false, message: 'Order changed. Please refresh.' });
    }

    return res.status(200).json({
      success: true,
      demo: true,
      message:
        'Demo simulation completed. No money was charged, and the order is not marked as paid.',
      order: completed,
    });
  } catch (error) {
    next(error);
  }
};
