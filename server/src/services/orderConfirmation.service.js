import { randomUUID } from 'crypto';
import { sendOrderConfirmationEmail } from './email.service.js';
import { MAX_JOB_ATTEMPTS, TERMINAL_JOB_ERRORS } from './orderJobConfig.js';

export const ORDER_CONFIRMATION_LOCK_MS = 5 * 60 * 1000;
export const ORDER_CONFIRMATION_RETRY_DELAY_MS = 60 * 1000;

const getSafeFailureCode = (value) =>
  String(value || 'unknown_failure')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 80);

const getPaymentDetails = (order) => ({
  paymentMethod:
    order.paymentMethod === 'cod' ? 'Cash on Delivery (COD)' : 'Razorpay',
  paymentStatus: order.paymentMethod === 'cod' ? 'pending' : 'paid',
});

/**
 * Adapter around MongoDB. The claim uses a single conditional update so Vercel
 * invocations cannot independently send the same confirmation email.
 */
export const createMongoOrderConfirmationRepository = ({
  OrderModel,
  UserModel,
} = {}) => ({
  async claimEligibleOrder({ orderId, lockToken, now, lockExpiresAt, jobOnly = false }) {
    const lockIsAvailable = [
      { confirmationEmailLock: { $exists: false } },
      { confirmationEmailLock: null },
      { confirmationEmailLockExpiresAt: { $exists: false } },
      { confirmationEmailLockExpiresAt: null },
      { confirmationEmailLockExpiresAt: { $lte: now } },
    ];
    const retryIsDue = [
      { confirmationEmailNextRetryAt: { $exists: false } },
      { confirmationEmailNextRetryAt: null },
      { confirmationEmailNextRetryAt: { $lte: now } },
    ];

    return OrderModel.findOneAndUpdate(
      {
        _id: orderId,
        ...(jobOnly && { confirmationJobCreatedAt: { $exists: true } }),
        $and: [
          {
            $or: [
              { confirmationJobCreatedAt: { $exists: false } },
              { confirmationJobDeadline: { $gt: now }, confirmationEmailAttemptCount: { $lt: MAX_JOB_ATTEMPTS }, confirmationEmailLastErrorCode: { $nin: TERMINAL_JOB_ERRORS } },
            ],
          },
          {
            $or: [
              {
                paymentMethod: 'cod',
                orderStatus: { $ne: 'cancelled' },
              },
              {
                paymentMethod: 'razorpay',
                paymentStatus: 'paid',
              },
            ],
          },
          {
            $or: [
              {
                $and: [
                  {
                    $or: [
                      { confirmationEmailStatus: { $in: ['pending', 'failed'] } },
                      { confirmationEmailStatus: { $exists: false } },
                    ],
                  },
                  { $or: lockIsAvailable },
                  { $or: retryIsDue },
                ],
              },
              {
                $and: [
                  { confirmationEmailStatus: 'sending' },
                  { $or: lockIsAvailable },
                ],
              },
            ],
          },
        ],
      },
      {
        $set: {
          confirmationEmailStatus: 'sending',
          confirmationEmailLock: lockToken,
          confirmationEmailLockExpiresAt: lockExpiresAt,
          confirmationEmailAttemptedAt: now,
        },
        $inc: { confirmationEmailAttemptCount: 1 },
      },
      { new: true }
    ).lean();
  },

  async findCustomer(userId) {
    return UserModel.findById(userId).select('name email').lean();
  },

  async markAccepted({ orderId, lockToken, providerMessageId, sentAt }) {
    return OrderModel.updateOne(
      {
        _id: orderId,
        confirmationEmailStatus: 'sending',
        confirmationEmailLock: lockToken,
      },
      {
        $set: {
          confirmationEmailStatus: 'sent',
          confirmationEmailProviderMessageId: providerMessageId,
          confirmationEmailSentAt: sentAt,
        },
        $unset: {
          confirmationEmailLock: '',
          confirmationEmailLockExpiresAt: '',
          confirmationEmailLastErrorCode: '',
          confirmationEmailNextRetryAt: '',
        },
      }
    );
  },

  async markFailed({ orderId, lockToken, failureCode, nextRetryAt }) {
    return OrderModel.updateOne(
      {
        _id: orderId,
        confirmationEmailStatus: 'sending',
        confirmationEmailLock: lockToken,
      },
      {
        $set: {
          confirmationEmailStatus: 'failed',
          confirmationEmailLastErrorCode: getSafeFailureCode(failureCode),
          confirmationEmailNextRetryAt: nextRetryAt,
        },
        $unset: {
          confirmationEmailLock: '',
          confirmationEmailLockExpiresAt: '',
        },
      }
    );
  },
});

/**
 * The reusable business workflow. A failed provider call is persisted and can
 * be retried through an authenticated route; it never changes order/payment
 * success. The stable Resend idempotency key also protects an uncertain crash
 * between provider acceptance and MongoDB acknowledgement.
 */
export const createOrderConfirmationService = ({
  repository,
  sendEmail = sendOrderConfirmationEmail,
  now = () => new Date(),
  createLockToken = randomUUID,
  logger = console,
  lockMs = ORDER_CONFIRMATION_LOCK_MS,
  retryDelayMs = ORDER_CONFIRMATION_RETRY_DELAY_MS,
} = {}) => {
  if (!repository) {
    throw new Error('An order confirmation repository is required.');
  }

  const requestOrderConfirmationEmail = async ({ orderId, source = 'unknown', jobOnly = false }) => {
    const startedAt = now();
    const lockToken = createLockToken();
    const lockExpiresAt = new Date(startedAt.getTime() + lockMs);
    let claimedOrder;

    try {
      claimedOrder = await repository.claimEligibleOrder({
        orderId,
        lockToken,
        now: startedAt,
        lockExpiresAt,
        jobOnly,
      });
    } catch {
      logger.error?.(
        `[ORDER EMAIL] Unable to claim confirmation delivery for order ${orderId}.`
      );
      return { accepted: false, reason: 'claim_failed' };
    }

    if (!claimedOrder) {
      return { accepted: false, reason: 'not_eligible_or_already_claimed' };
    }

    try {
      const customer = await repository.findCustomer(claimedOrder.user);
      if (!customer?.email) {
        await repository.markFailed({
          orderId: claimedOrder._id,
          lockToken,
          failureCode: 'invalid_recipient',
          nextRetryAt: new Date(now().getTime() + retryDelayMs),
        });
        logger.warn?.(
          `[ORDER EMAIL] Confirmation not accepted for order ${claimedOrder._id}; customer email is unavailable.`
        );
        return { accepted: false, reason: 'invalid_recipient' };
      }

      const payment = getPaymentDetails(claimedOrder);
      const emailResult = await sendEmail({
        to: customer.email,
        customerName: claimedOrder.shippingAddress?.fullName || customer.name,
        orderId: String(claimedOrder._id),
        orderItems: claimedOrder.orderItems,
        totalAmountPaise: claimedOrder.totalAmountPaise,
        ...payment,
        shippingAddress: claimedOrder.shippingAddress,
        idempotencyKey: `order-confirmation/${claimedOrder._id}`,
      });

      if (!emailResult?.accepted) {
        const failureCode = getSafeFailureCode(
          emailResult?.providerErrorCode || emailResult?.reason
        );
        await repository.markFailed({
          orderId: claimedOrder._id,
          lockToken,
          failureCode,
          nextRetryAt: new Date(now().getTime() + retryDelayMs),
        });
        logger.warn?.(
          `[ORDER EMAIL] Confirmation not accepted for order ${claimedOrder._id}; reason=${failureCode}; source=${source}.`
        );
        return { accepted: false, reason: failureCode };
      }

      const acceptedAt = now();
      const updateResult = await repository.markAccepted({
        orderId: claimedOrder._id,
        lockToken,
        providerMessageId: emailResult.providerMessageId,
        sentAt: acceptedAt,
      });

      if (updateResult?.matchedCount === 0) {
        logger.warn?.(
          `[ORDER EMAIL] Resend accepted confirmation for order ${claimedOrder._id}, but its lease was no longer current.`
        );
        return { accepted: true, reason: 'accepted_state_reconciliation_needed' };
      }

      logger.info?.(
        `[ORDER EMAIL] Resend accepted confirmation for order ${claimedOrder._id}; this is not an inbox-delivery receipt.`
      );
      return {
        accepted: true,
        providerMessageId: emailResult.providerMessageId,
      };
    } catch {
      try {
        await repository.markFailed({
          orderId: claimedOrder._id,
          lockToken,
          failureCode: 'internal_error',
          nextRetryAt: new Date(now().getTime() + retryDelayMs),
        });
      } catch {
        // Preserve the original order/payment outcome even if recording failure is unavailable.
      }
      logger.error?.(
        `[ORDER EMAIL] Confirmation workflow failed safely for order ${claimedOrder._id}; source=${source}.`
      );
      return { accepted: false, reason: 'internal_error' };
    }
  };

  return { requestOrderConfirmationEmail };
};

let defaultOrderConfirmationService;

const getDefaultOrderConfirmationService = async () => {
  if (defaultOrderConfirmationService) {
    return defaultOrderConfirmationService;
  }

  const [{ default: OrderModel }, { default: UserModel }] = await Promise.all([
    import('../models/Order.js'),
    import('../models/User.js'),
  ]);

  defaultOrderConfirmationService = createOrderConfirmationService({
    repository: createMongoOrderConfirmationRepository({ OrderModel, UserModel }),
  });
  return defaultOrderConfirmationService;
};

export const requestOrderConfirmationEmail = async (options) => {
  const service = await getDefaultOrderConfirmationService();
  return service.requestOrderConfirmationEmail(options);
};
