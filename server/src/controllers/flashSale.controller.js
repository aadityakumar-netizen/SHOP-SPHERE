import mongoose from 'mongoose';
import Product from '../models/Product.js';
import { releaseExpired } from '../services/orderLifecycle.service.js';
import { noRunningSale, quoteProduct } from '../services/flashSale.service.js';

const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export async function launchSale(req, res, next) {
  try {
    const { id } = req.params;
    const { pricePaise, units, durationMinutes } = req.body || {};
    if (!mongoose.isObjectIdOrHexString(id) ||
        !Number.isSafeInteger(pricePaise) || pricePaise < 100 ||
        !Number.isSafeInteger(units) || units < 1 ||
        !Number.isSafeInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
      throw error(400, 'Enter a product, a price of at least ₹1, whole units and 1 to 1440 minutes.');
    }
    await releaseExpired({ 'orderItems.product': id });
    const now = new Date();
    const sale = {
      _id: new mongoose.Types.ObjectId(), pricePaise, limit: units, remaining: units,
      endsAt: new Date(now.getTime() + durationMinutes * 60000),
    };
    const product = await Product.findOneAndUpdate({
      _id: id, isActive: true, pricePaise: { $gt: pricePaise }, stock: { $gte: units },
      ...noRunningSale(now),
    }, { $set: { flashSale: sale } }, { new: true, runValidators: true }).lean();
    if (!product) throw error(409, 'Check the product is active, the price is lower, enough stock remains and no sale is running.');
    res.status(201).json({ success: true, product: quoteProduct(product, now) });
  } catch (err) { next(err); }
}

export async function endSale(req, res, next) {
  try {
    const { id, saleId } = req.params;
    if (![id, saleId].every(value => mongoose.isObjectIdOrHexString(value))) {
      throw error(400, 'Invalid product or sale.');
    }
    const result = await Product.updateOne(
      { _id: id, 'flashSale._id': saleId }, { $unset: { flashSale: 1 } }
    );
    if (!result.matchedCount) throw error(409, 'This sale has already ended or changed.');
    res.json({ success: true });
  } catch (err) { next(err); }
}
