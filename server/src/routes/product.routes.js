import express from 'express';
import {
  getProducts,
  getCategories,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
} from '../controllers/product.controller.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// Public catalogue routes
const authorizeInventory = (req,res,next) => {
  if (!req.query.includeInactive) return next();
  return requireAuth(req,res,()=>requireAdmin(req,res,next));
};
router.get('/', authorizeInventory, getProducts);
router.get('/categories', getCategories);
router.get('/:id', authorizeInventory, getProductById);

// Admin-protected routes (requires authenticated user with admin role)
router.post('/', requireAuth, requireAdmin, createProduct);
router.patch('/:id', requireAuth, requireAdmin, updateProduct);
router.delete('/:id', requireAuth, requireAdmin, deleteProduct);

export default router;
