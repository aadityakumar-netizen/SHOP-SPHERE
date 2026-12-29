import express from 'express';
import healthRouter from './health.routes.js';
import productRouter from './product.routes.js';
import authRouter from './auth.routes.js';
import orderRouter from './order.routes.js';
import paymentRouter from './payment.routes.js';
import adminRouter from './admin.routes.js';
import wishlistRouter from './wishlist.routes.js';
import kitRouter from './kit.routes.js';
import recommendationRouter from './recommendation.routes.js';

const router = express.Router();

// Health check endpoint
router.use('/health', healthRouter);

// Products catalogue & admin product operations
router.use('/products', productRouter);

// Authentication endpoints
router.use('/auth', authRouter);

// Customer order endpoints
router.use('/orders', orderRouter);

// Razorpay Test Mode payments & webhooks
router.use('/payments', paymentRouter);

// Admin dashboard & order fulfillment management
router.use('/admin', adminRouter);

// Account-owned saved products
router.use('/wishlist', wishlistRouter);

// Saved and community shopping kits
router.use('/kits', kitRouter);

// Personalized product recommendation engine
router.use('/recommendations', recommendationRouter);

// Base API route
router.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Welcome to ShopSphere API v1',
    endpoints: {
      health: '/api/v1/health',
      products: '/api/v1/products',
      categories: '/api/v1/products/categories',
      auth: '/api/v1/auth',
      orders: '/api/v1/orders',
      payments: '/api/v1/payments',
      admin: '/api/v1/admin',
      recommendations: '/api/v1/recommendations',
      kits: '/api/v1/kits',
      wishlist: '/api/v1/wishlist',
    },
    phase: 'Phase 6: Order History, Admin Dashboard & Order Management Active',
  });
});

export default router;
