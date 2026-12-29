import express from 'express';
import Kit from '../models/Kit.js';
import Product from '../models/Product.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
const idPattern = /^[a-f0-9]{24}$/i;
const fields = new Set(['name', 'description', 'budgetPaise', 'productIds', 'isPublic']);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const checkId = id => {
  if (!idPattern.test(id)) throw fail(400, 'Invalid kit ID.');
  return id;
};

// Public and private responses expose only the kit content, never its owner ID,
// email, credentials or other account fields. Product names are historical labels;
// prices and availability are always obtained separately from the current catalogue.
const present = kit => ({
  id: String(kit._id), name: kit.name, description: kit.description,
  budgetPaise: kit.budgetPaise, items: kit.items.map(item => ({
    productId: String(item.productId), name: item.name,
  })), isPublic: kit.isPublic, createdAt: kit.createdAt, updatedAt: kit.updatedAt,
});

async function validated(body, existing = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some(key => !fields.has(key))) throw fail(400, 'Invalid kit fields.');
  const { name, description = '', budgetPaise, productIds, isPublic = false } = body;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 ||
      typeof description !== 'string' || description.trim().length > 500 ||
      !Number.isSafeInteger(budgetPaise) || budgetPaise < 100 || budgetPaise > 999999999999 ||
      typeof isPublic !== 'boolean' || !Array.isArray(productIds) || productIds.length < 1 ||
      productIds.length > 20 || productIds.some(id => typeof id !== 'string' || !idPattern.test(id))) {
    throw fail(400, 'Enter a kit name, valid budget and 1–20 distinct products.');
  }
  const ids = productIds.map(id => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw fail(400, 'Each product can appear only once.');
  const active = await Product.find({ _id: { $in: ids }, isActive: true }).select('_id name').lean();
  const names = new Map(existing.map(item => [String(item.productId), item.name]));
  for (const product of active) names.set(String(product._id), product.name);
  if (ids.some(id => !names.has(id))) throw fail(400, 'A selected product is no longer in the catalogue. Remove it and try again.');
  return { name: name.trim(), description: description.trim(), budgetPaise, isPublic,
    items: ids.map(productId => ({ productId, name: names.get(productId) })) };
}

async function list(req, res, filter) {
  const raw = req.query.page ?? '1';
  if (typeof raw !== 'string' || !/^\d{1,4}$/.test(raw) || Number(raw) < 1 || Number(raw) > 1000) {
    throw fail(400, 'Invalid page.');
  }
  const page = Number(raw), limit = 12;
  const kits = await Kit.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit)
    .limit(limit + 1).lean();
  res.json({ success: true, kits: kits.slice(0, limit).map(present), hasMore: kits.length > limit });
}

router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
// Separate owner and public routes: an unpublished kit looks exactly like a missing kit to guests.
router.get('/public', wrap((req, res) => list(req, res, { isPublic: true })));
router.get('/public/:id', wrap(async (req, res) => {
  const kit = await Kit.findOne({ _id: checkId(req.params.id), isPublic: true }).lean();
  if (!kit) throw fail(404, 'This shared kit is not available.');
  res.json({ success: true, kit: present(kit) });
}));
router.get('/mine', requireAuth, wrap((req, res) => list(req, res, { owner: req.user._id })));
router.get('/mine/:id', requireAuth, wrap(async (req, res) => {
  const kit = await Kit.findOne({ _id: checkId(req.params.id), owner: req.user._id }).lean();
  if (!kit) throw fail(404, 'Kit not found.');
  res.json({ success: true, kit: present(kit) });
}));
router.post('/', requireAuth, wrap(async (req, res) => {
  const values = await validated(req.body);
  const kit = await Kit.create({ ...values, owner: req.user._id });
  res.status(201).json({ success: true, kit: present(kit) });
}));
router.patch('/mine/:id', requireAuth, wrap(async (req, res) => {
  const filter = { _id: checkId(req.params.id), owner: req.user._id };
  const existing = await Kit.findOne(filter).lean();
  if (!existing) throw fail(404, 'Kit not found.');
  const values = await validated(req.body, existing.items);
  const saved = await Kit.findOneAndUpdate(filter, { $set: values }, { new: true, runValidators: true }).lean();
  if (!saved) throw fail(404, 'Kit not found.');
  res.json({ success: true, kit: present(saved) });
}));
router.delete('/mine/:id', requireAuth, wrap(async (req, res) => {
  const deleted = await Kit.findOneAndDelete({ _id: checkId(req.params.id), owner: req.user._id });
  if (!deleted) throw fail(404, 'Kit not found.');
  res.json({ success: true });
}));
export default router;
