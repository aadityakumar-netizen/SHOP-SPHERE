import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.JWT_SECRET = 'email_trigger_controller_test_secret_123456789';
process.env.RAZORPAY_KEY_SECRET = 'razorpay_test_secret_for_controller_tests';
process.env.RAZORPAY_WEBHOOK_SECRET = 'razorpay_webhook_secret_for_controller_tests';
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RESEND_API_KEY;
delete process.env.EMAIL_FROM;

const [{ default: Order }, { default: User }, { default: WebhookEvent }, payment] =
  await Promise.all([
    import('../src/models/Order.js'),
    import('../src/models/User.js'),
    import('../src/models/WebhookEvent.js'),
    import('../src/controllers/payment.controller.js'),
  ]);

const { verifyPayment, handleWebhook } = payment;

const makeResponse = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const makeOrder = (overrides = {}) => ({
  _id: '65b1f4c6e9a2d3b4c5d6e7f8',
  user: '507f1f77bcf86cd799439011',
  paymentMethod: 'razorpay',
  paymentStatus: 'pending',
  orderStatus: 'placed',
  razorpayOrderId: 'order_test_controller_1',
  orderItems: [{ name: 'Test Product', quantity: 1, lineTotalPaise: 100 }],
  totalAmountPaise: 100,
  shippingAddress: {
    fullName: 'Test Customer',
    street: '1 Test Street',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560001',
    country: 'India',
  },
  confirmationEmailStatus: 'pending',
  confirmationEmailAttemptCount: 0,
  async save() {
    return this;
  },
  ...overrides,
});

const installModelMocks = (order) => {
  const originals = {
    transaction: mongoose.connection.transaction,
    init: WebhookEvent.init,
    findById: Order.findById,
    findOne: Order.findOne,
    findOneAndUpdate: Order.findOneAndUpdate,
    updateOne: Order.updateOne,
    userFindById: User.findById,
    webhookFindOne: WebhookEvent.findOne,
    webhookCreate: WebhookEvent.create,
  };
  const events = [];

  Order.findById = async () => order;
  Order.findOne = async () => order;
  mongoose.connection.transaction = async work => work({});
  WebhookEvent.init = async () => {};
  Order.findOneAndUpdate = (_filter, update) => {
    if (Array.isArray(update)) {
      const fields = update[0].$set;
      order.paymentStatus = fields.paymentStatus;
      order.razorpayPaymentId = fields.razorpayPaymentId.$literal;
      order.orderStatus = 'processing';
      return order;
    }
    return claimEmail();
  };
  const claimEmail = () => ({
    lean: async () => {
      const isEligible =
        (order.paymentMethod === 'cod' && order.orderStatus !== 'cancelled') ||
        (order.paymentMethod === 'razorpay' && order.paymentStatus === 'paid');
      if (!isEligible || order.confirmationEmailStatus === 'sent' || order.confirmationEmailStatus === 'sending') {
        return null;
      }

      order.confirmationEmailStatus = 'sending';
      order.confirmationEmailLock = 'controller-test-lock';
      order.confirmationEmailAttemptCount += 1;
      return { ...order };
    },
  });
  Order.updateOne = async (_filter, update) => {
    Object.assign(order, update.$set || {});
    for (const key of Object.keys(update.$unset || {})) delete order[key];
    return { matchedCount: 1 };
  };
  User.findById = () => ({
    select: () => ({
      lean: async () => ({
        _id: order.user,
        name: 'Test Customer',
        email: 'customer@example.com',
      }),
    }),
  });
  WebhookEvent.findOne = async () => null;
  WebhookEvent.create = async (event) => {
    events.push(...event);
    return event;
  };

  return {
    events,
    restore() {
      mongoose.connection.transaction = originals.transaction;
      WebhookEvent.init = originals.init;
      Order.findById = originals.findById;
      Order.findOne = originals.findOne;
      Order.findOneAndUpdate = originals.findOneAndUpdate;
      Order.updateOne = originals.updateOne;
      User.findById = originals.userFindById;
      WebhookEvent.findOne = originals.webhookFindOne;
      WebhookEvent.create = originals.webhookCreate;
    },
  };
};

test('verified browser Razorpay payment remains successful when Resend is unconfigured', async () => {
  const order = makeOrder();
  const mocks = installModelMocks(order);
  const paymentId = 'pay_test_controller_1';
  const signature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${order.razorpayOrderId}|${paymentId}`)
    .digest('hex');
  const response = makeResponse();

  try {
    await verifyPayment(
      {
        body: {
          orderId: order._id,
          razorpayOrderId: order.razorpayOrderId,
          razorpayPaymentId: paymentId,
          razorpaySignature: signature,
        },
        user: { _id: order.user, role: 'customer' },
      },
      response,
      (error) => {
        throw error;
      }
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.verificationStatus, 'verified');
    assert.equal(order.paymentStatus, 'paid');
    assert.equal(order.confirmationEmailAttemptCount, 1);
    assert.equal(order.confirmationEmailStatus, 'failed');
    assert.equal(order.confirmationEmailLastErrorCode, 'not_configured');
  } finally {
    mocks.restore();
  }
});

test('authenticated Razorpay webhook settles first and safely triggers confirmation workflow', async () => {
  const order = makeOrder();
  const mocks = installModelMocks(order);
  const body = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_webhook_controller_1',
          order_id: order.razorpayOrderId,
          status: 'captured',
          currency: 'INR',
          amount: order.totalAmountPaise,
        },
      },
    },
  });
  const signature = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(body)
    .digest('hex');
  const response = makeResponse();

  try {
    await handleWebhook(
      {
        headers: {
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': 'evt_webhook_controller_1',
        },
        rawBody: Buffer.from(body),
        body: JSON.parse(body),
      },
      response,
      (error) => {
        throw error;
      }
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.received, true);
    assert.equal(order.paymentStatus, 'paid');
    assert.equal(order.orderStatus, 'processing');
    assert.equal(order.confirmationEmailAttemptCount, 1);
    assert.equal(order.confirmationEmailStatus, 'failed');
    assert.equal(order.confirmationEmailLastErrorCode, 'not_configured');
    assert.equal(mocks.events.length, 1);
  } finally {
    mocks.restore();
  }
});
