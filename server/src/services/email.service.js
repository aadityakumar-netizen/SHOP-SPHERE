import { Resend } from 'resend';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);

const getSafeProviderErrorCode = (error) => {
  const code = String(
    error?.name || error?.code || error?.statusCode || 'provider_error'
  )
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 80);

  return code || 'provider_error';
};

export const buildOrderConfirmationEmail = ({
  to,
  customerName,
  orderId,
  orderItems = [],
  totalAmountPaise,
  paymentMethod = 'Online Payment',
  paymentStatus = 'paid',
  shippingAddress,
}) => {
  const productRows = orderItems
    .map(
      (item) => `
        <tr>
          <td style="padding:10px;border-bottom:1px solid #eee">
            ${escapeHtml(item.name)}
          </td>
          <td style="padding:10px;text-align:center;border-bottom:1px solid #eee">
            ${Number(item.quantity) || 0}
          </td>
          <td style="padding:10px;text-align:right;border-bottom:1px solid #eee">
            &#8377;${((Number(item.lineTotalPaise) || 0) / 100).toFixed(2)}
          </td>
        </tr>`
    )
    .join('');

  const address = shippingAddress
    ? [
        shippingAddress.fullName,
        shippingAddress.street,
        shippingAddress.city,
        shippingAddress.state,
        shippingAddress.postalCode,
        shippingAddress.country,
      ]
        .filter(Boolean)
        .map(escapeHtml)
        .join('<br>')
    : 'Your saved delivery address';

  const isPaid = paymentStatus === 'paid';
  const amount = (Number(totalAmountPaise || 0) / 100).toFixed(2);

  return {
    to: [to],
    subject: `Order ${isPaid ? 'confirmed' : 'placed'} — ShopSphere #${String(orderId).slice(-8)}`,
    text: [
      `Hello ${customerName || 'Customer'},`,
      `Your ShopSphere order has been ${isPaid ? 'confirmed' : 'placed'}.`,
      `Order ID: ${orderId}`,
      `Payment method: ${paymentMethod}`,
      `Payment status: ${paymentStatus}`,
      `Total: INR ${amount}`,
      `Delivery address: ${shippingAddress ? `${shippingAddress.fullName}, ${shippingAddress.street}, ${shippingAddress.city}, ${shippingAddress.state}, ${shippingAddress.postalCode}, ${shippingAddress.country || 'India'}` : 'As provided at checkout'}`,
      'Thank you for shopping with ShopSphere.',
    ].join('\n'),
    html: `
      <div style="font-family:Arial,sans-serif;color:#222;max-width:620px;margin:auto;border:1px solid #eee;border-radius:12px;overflow:hidden">
        <div style="background:#171717;color:#fff;padding:24px">
          <h1 style="margin:0">ShopSphere</h1>
          <p style="margin:8px 0 0">Your shopping, confirmed.</p>
        </div>
        <div style="padding:24px">
          <h2>Hello ${escapeHtml(customerName || 'Customer')}!</h2>
          <p>Your order has been ${isPaid ? 'confirmed' : 'placed'} successfully.</p>
          <p><strong>Order ID:</strong> ${escapeHtml(orderId)}</p>
          <p><strong>Payment method:</strong> ${escapeHtml(paymentMethod)}</p>
          <p><strong>Payment status:</strong> ${escapeHtml(paymentStatus)}</p>
          <h3>Order summary</h3>
          <table style="width:100%;border-collapse:collapse">
            <thead><tr>
              <th style="text-align:left;padding:10px;background:#f7f7f7">Product</th>
              <th style="padding:10px;background:#f7f7f7">Qty</th>
              <th style="text-align:right;padding:10px;background:#f7f7f7">Amount</th>
            </tr></thead>
            <tbody>${productRows}</tbody>
          </table>
          <h3 style="text-align:right">Total: &#8377;${amount}</h3>
          <h3>Delivery address</h3>
          <p style="line-height:1.7">${address}</p>
          <p>We'll notify you when your order status changes.</p>
          <p>Thank you for shopping with ShopSphere!</p>
        </div>
      </div>
    `,
  };
};

/**
 * Sends a message through Resend's HTTPS API. `accepted` means Resend accepted
 * the request; inbox delivery, bounces, and complaints are provider events and
 * are intentionally not represented as delivery here.
 */
export const createOrderConfirmationEmailSender = ({
  environment = process.env,
  resendClient,
} = {}) => {
  const apiKey = (environment.RESEND_API_KEY || '').trim();
  const from = (environment.EMAIL_FROM || '').trim();
  const replyTo = (environment.EMAIL_REPLY_TO || '').trim();
  const client = resendClient || (apiKey ? new Resend(apiKey) : null);

  return async ({ idempotencyKey, ...message }) => {
    if (!apiKey || !from || !client) {
      return { accepted: false, reason: 'not_configured' };
    }

    if (!message.to || !EMAIL_PATTERN.test(message.to)) {
      return { accepted: false, reason: 'invalid_recipient' };
    }

    try {
      const payload = {
        ...buildOrderConfirmationEmail(message),
        from,
      };

      if (replyTo) {
        payload.replyTo = replyTo;
      }

      const { data, error } = await client.emails.send(payload, {
        idempotencyKey,
      });

      if (error || !data?.id) {
        return {
          accepted: false,
          reason: 'provider_rejected',
          providerErrorCode: getSafeProviderErrorCode(error),
        };
      }

      return {
        accepted: true,
        provider: 'resend',
        providerMessageId: data.id,
      };
    } catch (error) {
      return {
        accepted: false,
        reason: 'provider_error',
        providerErrorCode: getSafeProviderErrorCode(error),
      };
    }
  };
};

// Resolve configuration at send time. This keeps local dotenv loading and warm
// Vercel instances predictable without caching credentials in module scope.
export const sendOrderConfirmationEmail = (message) =>
  createOrderConfirmationEmailSender()(message);
