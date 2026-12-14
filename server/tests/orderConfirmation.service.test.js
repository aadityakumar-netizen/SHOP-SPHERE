import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createOrderConfirmationEmailSender,
} from '../src/services/email.service.js';
import {
  createOrderConfirmationService,
} from '../src/services/orderConfirmation.service.js';

const NOW = new Date('2026-12-14T10:00:00.000Z');
const silentLogger = { info() {}, warn() {}, error() {} };

const clone = (value) => structuredClone(value);

class InMemoryConfirmationRepository {
  constructor({ orders, users }) {
    this.orders = new Map(orders.map((order) => [String(order._id), clone(order)]));
    this.users = new Map(users.map((user) => [String(user._id), clone(user)]));
  }

  async claimEligibleOrder({ orderId, lockToken, now, lockExpiresAt }) {
    const order = this.orders.get(String(orderId));
    if (!order) return null;

    const isEligible =
      (order.paymentMethod === 'cod' && order.orderStatus !== 'cancelled') ||
      (order.paymentMethod === 'razorpay' && order.paymentStatus === 'paid');
    const lockExpired =
      !order.confirmationEmailLockExpiresAt ||
      new Date(order.confirmationEmailLockExpiresAt) <= now;
    const retryIsDue =
      !order.confirmationEmailNextRetryAt ||
      new Date(order.confirmationEmailNextRetryAt) <= now;
    const claimable =
      ['pending', 'failed', undefined].includes(order.confirmationEmailStatus) ||
      (order.confirmationEmailStatus === 'sending' && lockExpired);

    if (
      !isEligible ||
      !claimable ||
      (!lockExpired && order.confirmationEmailStatus === 'sending') ||
      (!retryIsDue && ['pending', 'failed', undefined].includes(order.confirmationEmailStatus))
    ) {
      return null;
    }

    order.confirmationEmailStatus = 'sending';
    order.confirmationEmailLock = lockToken;
    order.confirmationEmailLockExpiresAt = lockExpiresAt;
    order.confirmationEmailAttemptedAt = now;
    order.confirmationEmailAttemptCount = (order.confirmationEmailAttemptCount || 0) + 1;
    return clone(order);
  }

  async findCustomer(userId) {
    return clone(this.users.get(String(userId)) || null);
  }

  async markAccepted({ orderId, lockToken, providerMessageId, sentAt }) {
    const order = this.orders.get(String(orderId));
    if (
      !order ||
      order.confirmationEmailStatus !== 'sending' ||
      order.confirmationEmailLock !== lockToken
    ) {
      return { matchedCount: 0 };
    }

    order.confirmationEmailStatus = 'sent';
    order.confirmationEmailProviderMessageId = providerMessageId;
    order.confirmationEmailSentAt = sentAt;
    delete order.confirmationEmailLock;
    delete order.confirmationEmailLockExpiresAt;
    delete order.confirmationEmailLastErrorCode;
    return { matchedCount: 1 };
  }

  async markFailed({ orderId, lockToken, failureCode, nextRetryAt }) {
    const order = this.orders.get(String(orderId));
    if (
      !order ||
      order.confirmationEmailStatus !== 'sending' ||
      order.confirmationEmailLock !== lockToken
    ) {
      return { matchedCount: 0 };
    }

    order.confirmationEmailStatus = 'failed';
    order.confirmationEmailLastErrorCode = failureCode;
    order.confirmationEmailNextRetryAt = nextRetryAt;
    delete order.confirmationEmailLock;
    delete order.confirmationEmailLockExpiresAt;
    return { matchedCount: 1 };
  }

  getOrder(id) {
    return clone(this.orders.get(String(id)));
  }
}

const makeOrder = (overrides = {}) => ({
  _id: 'order-1',
  user: 'user-1',
  paymentMethod: 'cod',
  paymentStatus: 'pending',
  orderStatus: 'placed',
  orderItems: [
    {
      name: 'Test Product',
      quantity: 1,
      lineTotalPaise: 100,
    },
  ],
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
  ...overrides,
});

const makeRepository = (orders = [makeOrder()]) =>
  new InMemoryConfirmationRepository({
    orders,
    users: [{ _id: 'user-1', name: 'Test Customer', email: 'customer@example.com' }],
  });

const makeService = ({ repository, sendEmail, now = () => new Date(NOW) }) =>
  createOrderConfirmationService({
    repository,
    sendEmail,
    now,
    createLockToken: () => 'test-lock',
    logger: silentLogger,
  });

test('COD order confirmation is accepted once and records Resend acceptance state', async () => {
  const repository = makeRepository();
  const calls = [];
  const service = makeService({
    repository,
    sendEmail: async (message) => {
      calls.push(message);
      return { accepted: true, providerMessageId: 'email_cod_1' };
    },
  });

  const result = await service.requestOrderConfirmationEmail({
    orderId: 'order-1',
    source: 'cod_order_created',
  });

  assert.equal(result.accepted, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].paymentMethod, 'Cash on Delivery (COD)');
  assert.equal(calls[0].paymentStatus, 'pending');
  const order = repository.getOrder('order-1');
  assert.equal(order.confirmationEmailStatus, 'sent');
  assert.equal(order.confirmationEmailProviderMessageId, 'email_cod_1');
  assert.deepEqual(order.confirmationEmailSentAt, NOW);
});

test('only paid Razorpay orders are eligible for confirmation', async () => {
  const repository = makeRepository([
    makeOrder({ _id: 'pending', paymentMethod: 'razorpay', paymentStatus: 'pending' }),
    makeOrder({ _id: 'failed', paymentMethod: 'razorpay', paymentStatus: 'failed' }),
    makeOrder({ _id: 'paid', paymentMethod: 'razorpay', paymentStatus: 'paid', orderStatus: 'processing' }),
  ]);
  let sendCount = 0;
  const service = makeService({
    repository,
    sendEmail: async () => ({ accepted: true, providerMessageId: `email_${++sendCount}` }),
  });

  assert.equal((await service.requestOrderConfirmationEmail({ orderId: 'pending' })).accepted, false);
  assert.equal((await service.requestOrderConfirmationEmail({ orderId: 'failed' })).accepted, false);
  assert.equal((await service.requestOrderConfirmationEmail({ orderId: 'paid' })).accepted, true);
  assert.equal(sendCount, 1);
  assert.equal(repository.getOrder('pending').confirmationEmailStatus, 'pending');
  assert.equal(repository.getOrder('failed').confirmationEmailStatus, 'pending');
});

test('webhook-first and browser-verification-first paths share one confirmation', async () => {
  const repository = makeRepository([
    makeOrder({ paymentMethod: 'razorpay', paymentStatus: 'paid', orderStatus: 'processing' }),
  ]);
  let sendCount = 0;
  const service = makeService({
    repository,
    sendEmail: async () => ({ accepted: true, providerMessageId: `email_${++sendCount}` }),
  });

  const webhookResult = await service.requestOrderConfirmationEmail({
    orderId: 'order-1',
    source: 'razorpay_webhook_capture',
  });
  const browserResult = await service.requestOrderConfirmationEmail({
    orderId: 'order-1',
    source: 'razorpay_browser_verification_retry',
  });

  assert.equal(webhookResult.accepted, true);
  assert.equal(browserResult.accepted, false);
  assert.equal(sendCount, 1);
});

test('concurrent confirmation attempts claim only one provider send', async () => {
  const repository = makeRepository([
    makeOrder({ paymentMethod: 'razorpay', paymentStatus: 'paid', orderStatus: 'processing' }),
  ]);
  let sendCount = 0;
  const service = makeService({
    repository,
    sendEmail: async () => ({ accepted: true, providerMessageId: `email_${++sendCount}` }),
  });

  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      service.requestOrderConfirmationEmail({ orderId: 'order-1', source: 'concurrent_test' })
    )
  );

  assert.equal(results.filter((result) => result.accepted).length, 1);
  assert.equal(sendCount, 1);
});

test('missing Resend configuration fails safely and leaves a retryable delivery state', async () => {
  const repository = makeRepository();
  const unconfiguredSender = createOrderConfirmationEmailSender({ environment: {} });
  const service = makeService({ repository, sendEmail: unconfiguredSender });

  const result = await service.requestOrderConfirmationEmail({ orderId: 'order-1' });

  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'not_configured');
  const order = repository.getOrder('order-1');
  assert.equal(order.confirmationEmailStatus, 'failed');
  assert.equal(order.confirmationEmailLastErrorCode, 'not_configured');
});

test('provider rejection is retryable and stale leases are safely recovered', async () => {
  const repository = makeRepository([
    makeOrder({
      confirmationEmailStatus: 'sending',
      confirmationEmailAttemptCount: 1,
      confirmationEmailLock: 'abandoned-lock',
      confirmationEmailLockExpiresAt: new Date(NOW.getTime() - 1),
    }),
  ]);
  let shouldReject = true;
  let currentTime = new Date(NOW);
  const service = makeService({
    repository,
    now: () => new Date(currentTime),
    sendEmail: async () => {
      if (shouldReject) {
        return { accepted: false, reason: 'provider_rejected', providerErrorCode: 'validation_error' };
      }
      return { accepted: true, providerMessageId: 'email_retry_1' };
    },
  });

  const failed = await service.requestOrderConfirmationEmail({ orderId: 'order-1' });
  assert.equal(failed.accepted, false);
  assert.equal(repository.getOrder('order-1').confirmationEmailStatus, 'failed');
  assert.equal(repository.getOrder('order-1').confirmationEmailLastErrorCode, 'validation_error');

  shouldReject = false;
  currentTime = new Date(NOW.getTime() + 60 * 1000);
  const retried = await service.requestOrderConfirmationEmail({ orderId: 'order-1' });
  assert.equal(retried.accepted, true);
  const order = repository.getOrder('order-1');
  assert.equal(order.confirmationEmailStatus, 'sent');
  assert.equal(order.confirmationEmailAttemptCount, 3);
});

test('Resend sender preserves the order template and forwards the stable idempotency key', async () => {
  const requests = [];
  const sender = createOrderConfirmationEmailSender({
    environment: {
      RESEND_API_KEY: 'test_key_not_real',
      EMAIL_FROM: 'ShopSphere <onboarding@resend.dev>',
      EMAIL_REPLY_TO: 'support@example.com',
    },
    resendClient: {
      emails: {
        send: async (payload, options) => {
          requests.push({ payload, options });
          return { data: { id: 'email_template_1' }, error: null };
        },
      },
    },
  });

  const result = await sender({
    to: 'customer@example.com',
    customerName: 'Test Customer',
    orderId: 'order-template-1',
    orderItems: [{ name: 'Test Product', quantity: 1, lineTotalPaise: 100 }],
    totalAmountPaise: 100,
    paymentMethod: 'Cash on Delivery (COD)',
    paymentStatus: 'pending',
    shippingAddress: makeOrder().shippingAddress,
    idempotencyKey: 'order-confirmation/order-template-1',
  });

  assert.equal(result.accepted, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].payload.from, 'ShopSphere <onboarding@resend.dev>');
  assert.equal(requests[0].payload.replyTo, 'support@example.com');
  assert.match(requests[0].payload.html, /Your shopping, confirmed/);
  assert.equal(requests[0].options.idempotencyKey, 'order-confirmation/order-template-1');
});
