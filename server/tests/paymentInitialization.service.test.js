import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRazorpayReceipt,
  getSafeRazorpayErrorDetails,
  initializeRazorpayOrder,
} from '../src/services/razorpayOrderInitialization.service.js';

const ORDER_ID = '65b1f4c6e9a2d3b4c5d6e7f8';

const clone = (value) =>
  value
    ? {
        ...value,
        _id: value._id,
        shippingAddress: { ...value.shippingAddress },
      }
    : null;

class InMemoryOrderModel {
  constructor(order = {}) {
    this.current = {
      _id: ORDER_ID,
      totalAmountPaise: 300,
      paymentStatus: 'pending',
      orderStatus: 'placed',
      shippingAddress: { phone: '9876543210' },
      ...order,
    };
  }

  async findOneAndUpdate(filter, update) {
    const order = this.current;
    const orderIdMatches = String(order._id) === String(filter._id);
    const canPay = order.paymentStatus !== 'paid' && order.orderStatus !== 'cancelled';
    if (!orderIdMatches || !canPay) return null;

    const isAttach = Object.hasOwn(filter, 'razorpayOrderInitializationLock');
    if (isAttach) {
      if (order.razorpayOrderInitializationLock !== filter.razorpayOrderInitializationLock) {
        return null;
      }

      Object.assign(order, update.$set || {});
      if (update.$unset) {
        for (const key of Object.keys(update.$unset)) delete order[key];
      }
      return clone(order);
    }

    const allowedGatewayId =
      !order.razorpayOrderId ||
      order.razorpayOrderId === '' ||
      order.razorpayOrderId.startsWith('order_test_');
    const expiration = filter.$and[1].$or[2].razorpayOrderInitializationLockExpiresAt.$lte;
    const lockAvailable =
      !order.razorpayOrderInitializationLock ||
      !order.razorpayOrderInitializationLockExpiresAt ||
      order.razorpayOrderInitializationLockExpiresAt <= expiration;

    if (!allowedGatewayId || !lockAvailable) return null;

    Object.assign(order, update.$set || {});
    return clone(order);
  }

  async findById(orderId) {
    return String(orderId) === String(this.current._id) ? clone(this.current) : null;
  }

  async updateOne(filter, update) {
    if (
      String(filter._id) === String(this.current._id) &&
      this.current.razorpayOrderInitializationLock === filter.razorpayOrderInitializationLock
    ) {
      for (const key of Object.keys(update.$unset || {})) delete this.current[key];
    }
    return { acknowledged: true };
  }
}

const createGateway = ({ existingOrders = [], pauseLookup = false } = {}) => {
  const orders = [...existingOrders];
  let createCalls = 0;
  let releaseLookup;
  const lookupStarted = new Promise((resolve) => {
    releaseLookup = resolve;
  });
  let markLookupStarted;
  const lookupObserved = new Promise((resolve) => {
    markLookupStarted = resolve;
  });

  return {
    gateway: {
      orders: {
        all: async ({ receipt }) => {
          markLookupStarted();
          if (pauseLookup) await lookupStarted;
          return { items: orders.filter((order) => order.receipt === receipt) };
        },
        create: async (payload) => {
          createCalls += 1;
          const created = {
            id: `order_RealGateway${createCalls}`,
            receipt: payload.receipt,
            notes: payload.notes,
          };
          orders.push(created);
          return created;
        },
      },
    },
    get createCalls() {
      return createCalls;
    },
    releaseLookup,
    lookupObserved,
  };
};

const initialize = (repo, gateway) =>
  initializeRazorpayOrder({
    order: repo.current,
    OrderModel: repo,
    razorpay: gateway,
    userEmail: 'customer@example.test',
    createLockToken: () => 'test-lock',
  });

test('uses the full MongoDB ID in a Razorpay-safe receipt', () => {
  const receipt = buildRazorpayReceipt(ORDER_ID);
  assert.equal(receipt, `receipt_${ORDER_ID}`);
  assert.equal(receipt.length, 32);
  assert.throws(() => buildRazorpayReceipt('not-an-object-id'));
});

test('captures Razorpay API diagnostics without exposing credentials', () => {
  const diagnostic = getSafeRazorpayErrorDetails({
    statusCode: 401,
    error: {
      code: 'BAD_REQUEST_ERROR',
      description: 'Authentication failed for rzp_test_abcdefghijklmnop',
      reason: 'authorization=super-secret-value',
    },
  });

  assert.deepEqual(diagnostic, {
    statusCode: 401,
    code: 'BAD_REQUEST_ERROR',
    description: 'Authentication failed for [REDACTED_KEY_ID]',
    reason: 'authorization=[REDACTED]',
  });
});

test('reuses an existing saved gateway order on a retry', async () => {
  const repo = new InMemoryOrderModel();
  const fakeGateway = createGateway();

  const first = await initialize(repo, fakeGateway.gateway);
  const second = await initialize(repo, fakeGateway.gateway);

  assert.equal(first.state, 'created');
  assert.equal(second.state, 'existing');
  assert.equal(first.razorpayOrderId, second.razorpayOrderId);
  assert.equal(fakeGateway.createCalls, 1);
  assert.equal(repo.current.razorpayOrderInitializationLock, undefined);
});

test('does not return a gateway order for a concurrently paid ShopSphere order', async () => {
  const repo = new InMemoryOrderModel({
    paymentStatus: 'paid',
    razorpayOrderId: 'order_AlreadyPaidGateway',
  });
  const fakeGateway = createGateway();

  const result = await initialize(repo, fakeGateway.gateway);

  assert.equal(result.state, 'unavailable');
  assert.equal(fakeGateway.createCalls, 0);
});

test('allows only one concurrent initialization to call Razorpay', async () => {
  const repo = new InMemoryOrderModel();
  const fakeGateway = createGateway({ pauseLookup: true });

  const first = initialize(repo, fakeGateway.gateway);
  await fakeGateway.lookupObserved;
  const concurrentRetry = await initialize(repo, fakeGateway.gateway);

  assert.equal(concurrentRetry.state, 'in_progress');
  assert.equal(fakeGateway.createCalls, 0);

  fakeGateway.releaseLookup();
  const completed = await first;
  assert.equal(completed.state, 'created');
  assert.equal(fakeGateway.createCalls, 1);
  assert.equal(repo.current.razorpayOrderId, completed.razorpayOrderId);
});

test('recovers an order made before a stale lock was released', async () => {
  const receipt = buildRazorpayReceipt(ORDER_ID);
  const repo = new InMemoryOrderModel({
    razorpayOrderInitializationLock: 'abandoned-lock',
    razorpayOrderInitializationLockExpiresAt: new Date(Date.now() - 1_000),
  });
  const fakeGateway = createGateway({
    existingOrders: [
      {
        id: 'order_RecoveredGateway',
        receipt,
        notes: { mongoOrderId: ORDER_ID },
      },
    ],
  });

  const result = await initialize(repo, fakeGateway.gateway);

  assert.equal(result.state, 'recovered');
  assert.equal(result.razorpayOrderId, 'order_RecoveredGateway');
  assert.equal(fakeGateway.createCalls, 0);
  assert.equal(repo.current.razorpayOrderInitializationLock, undefined);
});

test('releases its lock when Razorpay rejects initialization', async () => {
  const repo = new InMemoryOrderModel();
  const rejectedGateway = {
    orders: {
      all: async () => ({ items: [] }),
      create: async () => {
        throw {
          statusCode: 401,
          error: {
            code: 'BAD_REQUEST_ERROR',
            description: 'Authentication failed',
            reason: 'invalid_credentials',
          },
        };
      },
    },
  };

  await assert.rejects(
    initialize(repo, rejectedGateway),
    (error) => error.statusCode === 401 && error.error.code === 'BAD_REQUEST_ERROR'
  );
  assert.equal(repo.current.razorpayOrderInitializationLock, undefined);
  assert.equal(repo.current.razorpayOrderId, undefined);
});

test('releases its lock if the order becomes unavailable during gateway initialization', async () => {
  const repo = new InMemoryOrderModel();
  const gateway = {
    orders: {
      all: async () => ({ items: [] }),
      create: async () => {
        // Simulate a concurrent verified payment or cancellation after this
        // invocation acquired its lock, but before it can persist its ID.
        repo.current.paymentStatus = 'paid';
        return { id: 'order_ChangedStateGateway' };
      },
    },
  };

  const result = await initialize(repo, gateway);

  assert.equal(result.state, 'unavailable');
  assert.equal(repo.current.razorpayOrderInitializationLock, undefined);
  assert.equal(repo.current.razorpayOrderId, undefined);
});
