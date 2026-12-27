import { saleTimes } from './flashSale.js';
const ID = /^[a-f0-9]{24}$/i;
const integer = value => Number.isSafeInteger(value) && value >= 0;
export const PAYMENT_METHODS = ['razorpay','cod','demo-card','demo-netbanking','demo-wallet'];
export const ADDRESS_FIELDS = ['fullName','phone','street','city','state','postalCode'];
export const ATTEMPT_STORAGE_KEY = 'shopsphere_checkout_attempt';

// The server validates and aggregates this exact shape; quote checks are added only at checkout.
export function cartRequest(items) {
  if (!Array.isArray(items)) return null;
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const id = item?.product?._id;
    if (typeof id !== 'string' || !ID.test(id) || seen.has(id.toLowerCase()) || !Number.isSafeInteger(item.quantity) || item.quantity <= 0) return null;
    seen.add(id.toLowerCase());
    result.push({ productId:id.toLowerCase(), quantity:item.quantity });
  }
  return result.sort((a,b) => a.productId.localeCompare(b.productId));
}

// A successful validation response can still report missing or understocked
// products. Don't silently add stale price totals for missing records.
export function parseCartQuote(response, request) {
  if (!Array.isArray(request) || !Array.isArray(response?.items) || !Array.isArray(response.stockErrors) ||
      typeof response.isValid !== 'boolean' || response.success !== response.isValid) throw new Error('Invalid cart verification response.');
  saleTimes(response);
  const expected = new Map(request.map(entry => [entry.productId,entry.quantity]));
  const lines = new Map(), errors = new Set();
  let subtotal = 0;
  for (const entry of response.stockErrors) {
    const id = entry?.productId;
    if (!expected.has(id) || errors.has(id)) throw new Error('Invalid cart verification response.');
    errors.add(id);
  }
  for (const entry of response.items) {
    const product = entry?.product, id = product?.id;
    if (!expected.has(id) || lines.has(id) || entry.quantity !== expected.get(id) ||
        !integer(product.pricePaise) || product.pricePaise < 100 || !integer(product.stock) ||
        !integer(entry.lineTotalPaise) || entry.lineTotalPaise !== product.pricePaise * entry.quantity ||
        typeof entry.isStockSufficient !== 'boolean' ||
        entry.isStockSufficient !== (product.stock >= entry.quantity) ||
        errors.has(id) === entry.isStockSufficient) throw new Error('Invalid cart verification response.');
    subtotal += entry.lineTotalPaise;
    if (!integer(subtotal)) throw new Error('Invalid cart verification response.');
    lines.set(id,{ id,pricePaise:product.pricePaise,stock:product.stock,name:product.name,imageUrl:product.imageUrl,quantity:entry.quantity,lineTotalPaise:entry.lineTotalPaise, ...(product.flashSale && {flashSale:product.flashSale}) });
  }
  for (const id of expected.keys()) if (!lines.has(id) && !errors.has(id)) throw new Error('Incomplete cart verification response.');
  if (response.isValid !== (errors.size === 0) || !integer(response.subtotalPaise) || response.subtotalPaise !== subtotal ||
      !integer(response.shippingPaise) || !integer(response.totalAmountPaise) || response.totalAmountPaise !== subtotal + response.shippingPaise) throw new Error('Invalid cart verification response.');
  return { valid:response.isValid, complete:lines.size === expected.size, lines, errors, subtotalPaise:subtotal,
    shippingPaise:response.shippingPaise,totalAmountPaise:response.totalAmountPaise };
}

export function reviewCartLine(item, quote) {
  const id = typeof item.product._id === 'string' ? item.product._id.toLowerCase() : '';
  const live = quote?.lines.get(id);
  const missing = Boolean(quote && !live);
  const stockConfirmed = Boolean(live);
  const stock = live?.stock ?? (missing ? 0 : item.product.stock);
  const pricePaise = live?.pricePaise ?? item.product.pricePaise;
  const lineTotalPaise = missing ? null : pricePaise * item.quantity;
  return { live, missing, stockConfirmed, stock, pricePaise, lineTotalPaise,
    insufficient:stockConfirmed && item.quantity > stock,
    priceChanged:stockConfirmed && pricePaise !== item.product.pricePaise,
    canIncrease:integer(stock) && item.quantity < stock };
}

export function applyCartQuantity(items, productId, requested, live) {
  if (!Number.isSafeInteger(requested) || requested < 1) return items;
  return items.map(item => {
    if (item.product._id !== productId) return item;
    let product = item.product;
    if (live?.id === productId.toLowerCase() && integer(live.stock) && integer(live.pricePaise) && live.pricePaise >= 100) {
      product = {...product,stock:live.stock,pricePaise:live.pricePaise};
    }
    // A stock reduction must not create a zero-quantity line or silently
    // rewrite the entire cart. Decreases remain available even if stock is zero.
    const qty = requested <= item.quantity ? requested : Math.max(item.quantity,Math.min(requested,integer(product.stock) ? product.stock : 0));
    return {...item,product,quantity:qty};
  });
}

export function validateDelivery(address) {
  const normalized = {}, errors = {};
  const labels = {fullName:'Enter your full name.',street:'Enter your delivery address.',city:'Enter your city.',state:'Enter your state.'};
  for (const field of ADDRESS_FIELDS) {
    normalized[field] = typeof address?.[field] === 'string' ? address[field].trim() : '';
    if (labels[field] && !normalized[field]) errors[field] = labels[field];
  }
  if (!/^[6-9]\d{9}$/.test(normalized.phone)) errors.phone = 'Enter a valid 10-digit Indian mobile number.';
  if (!/^\d{6}$/.test(normalized.postalCode)) errors.postalCode = 'Enter a valid 6-digit PIN code.';
  return { address:normalized,errors,valid:Object.keys(errors).length === 0 };
}

export function checkoutPayload(items, address, method, quote) {
  const request = cartRequest(items);
  const delivery = validateDelivery(address);
  if (!request?.length || !delivery.valid || !PAYMENT_METHODS.includes(method)) return null;
  const demo = method.startsWith('demo-');
  return { paymentMethod:demo ? 'demo' : method, ...(demo && { demoPaymentMethod:method.slice(5) }),
    items:quote ? request.map(line => ({...line,expectedPricePaise:quote.lines.get(line.productId)?.pricePaise})) : request, shippingAddress:delivery.address };
}

// Store only the existing opaque checkout reference, never shipping details,
// payment data, or a new idempotency key. A reload can still replay an order.
export function checkoutWasAttempted(storage, key) {
  try { return Boolean(key && storage.getItem(ATTEMPT_STORAGE_KEY) === key); } catch { return false; }
}
export function markCheckoutAttempt(storage,key) {
  if (key) { try { storage.setItem(ATTEMPT_STORAGE_KEY,key); } catch { /* in-memory guard remains */ } }
}
export function forgetCheckoutAttempt(storage,key) {
  if (checkoutWasAttempted(storage,key)) { try { storage.removeItem(ATTEMPT_STORAGE_KEY); } catch { /* safe to retain marker */ } }
}
