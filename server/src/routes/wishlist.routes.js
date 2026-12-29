import express from 'express';
import Wishlist from '../models/Wishlist.js';
import Product from '../models/Product.js';
import { requireAuth } from '../middleware/auth.js';
import { quoteProduct } from '../services/flashSale.service.js';
import { releaseExpired } from '../services/orderLifecycle.service.js';

const router = express.Router();
const MAX_ITEMS = 100;
const productFields = '_id name slug category brand description imageUrl stock pricePaise rating numReviews flashSale';
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const id = value => {
  if (!/^[a-f0-9]{24}$/i.test(value)) throw fail(400, 'Invalid product ID.');
  return value.toLowerCase();
};

async function present(owner) {
  const saved = await Wishlist.findById(owner).select('productIds').lean();
  const ids = (saved?.productIds || []).map(String).reverse();
  // Missing or inactive items stay removable without exposing hidden product data.
  if (ids.length) await releaseExpired();
  const now = new Date();
  const products = ids.length
    ? await Product.find({ _id: { $in: ids }, isActive: true }).select(productFields).lean() : [];
  const byId = new Map(products.map(p => [String(p._id), quoteProduct(p, now)]));
  return { success: true, items: ids.map(productId => ({ productId, product: byId.get(productId) || null })), serverTime: now.toISOString() };
}

router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.use(requireAuth);
router.get('/', wrap(async (req, res) => res.json(await present(req.user._id))));

router.put('/:productId', wrap(async (req, res) => {
  const productId = id(req.params.productId);
  const owner = req.user._id;
  if (!await Product.exists({ _id: productId, isActive: true })) throw fail(404, 'This product is no longer available.');
  // Concurrent first saves may race on the unique account key. The existing
  // list is safe to reuse; never overwrite it with a new array.
  try {
    await Wishlist.updateOne({ _id: owner }, { $setOnInsert: { productIds: [] } }, { upsert: true });
  } catch (error) { if (error.code !== 11000) throw error; }
  // Idempotent add; predicate and add-to-set execute atomically.
  const result = await Wishlist.updateOne({
    _id: owner, $or: [{ productIds: productId }, { [`productIds.${MAX_ITEMS - 1}`]: { $exists: false } }],
  }, { $addToSet: { productIds: productId } });
  if (!result.matchedCount) throw fail(409, 'Your wishlist is full (100 products). Remove an item first.');
  res.json(await present(owner));
}));

router.delete('/:productId', wrap(async (req, res) => {
  const productId = id(req.params.productId);
  await Wishlist.updateOne({ _id: req.user._id }, { $pull: { productIds: productId } });
  res.json(await present(req.user._id));
}));

export default router;
