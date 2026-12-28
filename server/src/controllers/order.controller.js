import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import { submitOrderConfirmation } from '../services/orderJobs.service.js';
import { jobConfig } from '../services/orderJobConfig.js';
import { quoteProduct } from '../services/flashSale.service.js';
import { changeStatus, releaseExpired, normalizeItems, placeOrder, shippingCost } from '../services/orderLifecycle.service.js';

/**
 * @route   POST /api/v1/orders/validate-cart
 * @desc    Validate cart items against live MongoDB prices and stock without creating an order
 * @access  Public
 */
export const validateCart = async (req, res, next) => {
  try {
    const items = normalizeItems(req.body.items);
    await releaseExpired();
    const now = new Date();
    let subtotalPaise = 0;
    const validatedItems = [];
    const stockErrors = [];

    // Read authoritative catalogue documents in one database round trip.
    // Preserve normalized cart order, missing-item errors and live Flash Sale
    // pricing. Final checkout still revalidates/reserves stock transactionally.
    const products = await Product.find({ _id: { $in: items.map(item => item.productId) } })
      .select('_id name imageUrl pricePaise stock isActive flashSale').lean();
    const productsById = new Map(products.map(product => [String(product._id), product]));

    for (const item of items) {
      const qty = item.quantity;
      const current = productsById.get(item.productId);
      const product = current && quoteProduct(current, now);
      if (!product || !product.isActive) {
        stockErrors.push({
          productId: item.productId,
          message: 'Product is no longer available.',
        });
        continue;
      }

      const isStockSufficient = product.stock >= qty;
      if (!isStockSufficient) {
        stockErrors.push({
          productId: item.productId,
          name: product.name,
          availableStock: product.stock,
          requestedQty: qty,
          message: `Only ${product.stock} units available in stock.`,
        });
      }

      const lineTotalPaise = product.pricePaise * qty;
      subtotalPaise += lineTotalPaise;

      validatedItems.push({
        product: {
          id: product._id,
          name: product.name,
          imageUrl: product.imageUrl,
          pricePaise: product.pricePaise,
          stock: product.stock,
          ...(product.flashSale && { flashSale: product.flashSale }),
        },
        quantity: qty,
        lineTotalPaise,
        isStockSufficient,
      });
    }

    const shippingPaise = shippingCost(subtotalPaise);
    const totalAmountPaise = subtotalPaise + shippingPaise;

    res.status(200).json({
      serverTime: now,
      success: stockErrors.length === 0,
      isValid: stockErrors.length === 0,
      subtotalPaise,
      shippingPaise,
      totalAmountPaise,
      items: validatedItems,
      stockErrors,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/v1/orders
 * @desc    Create a new pending order with atomic stock reservation
 * @access  Private (Customer)
 */
export const createOrder = async (req, res, next) => {
  try {
    const { order, created } = await placeOrder(req.user._id, req.get('Idempotency-Key'), req.body);
    // Never contact the email provider inside a transaction retry.
    if ((created || jobConfig()) && order.paymentMethod === 'cod') {
      try {
        await submitOrderConfirmation({
          orderId: order._id.toString(),
          source: 'cod_order_created',
        });
      } catch {
        // Final safety net: confirmation delivery must never undo a COD order.
        console.error(
          `[ORDER EMAIL] COD confirmation workflow failed safely for order ${order._id}.`
        );
      }
    }

    res.status(created ? 201 : 200).json({
      success: true,
      replayed: !created,
      message: created ? 'Order created and stock reserved.' : 'Returning your existing order.',
      order,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/v1/orders/:id/retry-confirmation-email
 * @desc    Safely retry a pending or failed confirmation email
 * @access  Private (Order owner/Admin)
 */
export const retryOrderConfirmationEmail = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format.',
      });
    }

    const order = await Order.findById(id);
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

    const emailResult = await submitOrderConfirmation({
      orderId: order._id.toString(),
      source: 'customer_retry',
    });

    return res.status(200).json({
      success: true,
      emailAccepted: emailResult.accepted,
      ...(emailResult.pending && { emailQueued: Boolean(emailResult.queued), emailPending: true }),
      message: emailResult.pending ? 'Confirmation is pending in the background job system.' : emailResult.accepted
        ? 'Order confirmation has been accepted by the email provider.'
        : 'No new confirmation email was accepted. The order may be ineligible, already confirmed, or temporarily rate-limited for retry.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/v1/orders/my
 * @desc    Get order history for currently logged in customer
 * @access  Private (Customer)
 */
export const getMyOrders = async (req, res, next) => {
  try {
    await releaseExpired({ user: req.user._id });
    const orders = await Order.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/v1/orders/:id
 * @desc    Get single order details by ID (enforcing ownership or admin privilege)
 * @access  Private (Owner or Admin)
 */
export const getOrderById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format.',
      });
    }

    let order = await Order.findById(id).populate('user', 'name email').lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found.',
      });
    }

    // Authorization check: User must own the order, or be an admin
    const isOwner = order.user._id.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission to view this order.',
      });
    }

    await releaseExpired({ _id: id });
    if (order.reservationExpiresAt) order = await Order.findById(id).populate("user", "name email").lean();
    res.status(200).json({
      success: true, serverTime: new Date(),
      order,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   PATCH /api/v1/orders/:id/cancel
 * @desc    Cancel an unpaid order and restore stock
 * @access  Private (Owner or Admin)
 */
export const cancelOrder = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format.',
      });
    }

    const ownerId = req.user.role === 'admin' ? null : req.user._id;
    const order = await changeStatus(id, 'cancelled', ownerId);
    res.status(200).json({ success: true, message: 'Order cancelled.', order });
  } catch (error) {
    next(error);
  }
};

export default {
  validateCart,
  createOrder,
  getMyOrders,
  getOrderById,
  cancelOrder,
};

