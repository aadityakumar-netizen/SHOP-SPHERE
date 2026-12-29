import mongoose from 'mongoose';

// One bounded list per account. The account ID is the unique document key.
const wishlistSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  productIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }], default: [] },
}, { timestamps: true, versionKey: false });

export default mongoose.model('Wishlist', wishlistSchema);
