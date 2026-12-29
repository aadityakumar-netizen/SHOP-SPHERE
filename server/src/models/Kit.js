import mongoose from 'mongoose';

const itemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'Product' },
  name: { type: String, required: true, maxlength: 200 },
}, { _id: false });

const kitSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User', immutable: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', maxlength: 500 },
  budgetPaise: { type: Number, required: true, min: 100, max: 999999999999,
    validate: Number.isSafeInteger },
  items: { type: [itemSchema], required: true, validate: rows => rows.length > 0 && rows.length <= 20 },
  isPublic: { type: Boolean, default: false },
}, { timestamps: true });

kitSchema.index({ owner: 1, updatedAt: -1, _id: -1 });
kitSchema.index({ isPublic: 1, updatedAt: -1, _id: -1 });

export default mongoose.model('Kit', kitSchema);
