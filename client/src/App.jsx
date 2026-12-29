import React, { lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { WishlistProvider } from './context/WishlistContext';
import { CartProvider } from './context/CartContext';
import { RecommendationProvider } from './context/RecommendationContext';
import RootLayout from './layouts/RootLayout';
import HomePage from './pages/HomePage';
import ProtectedRoute from './components/ProtectedRoute';

// Keep discovery fast; download other pages only when their route is rendered.
const FlashSalesPage = lazy(() => import('./pages/FlashSalesPage'));
const FlashDealsPage = lazy(() => import('./pages/FlashDealsPage'));
const CustomKitPage = lazy(() => import('./pages/CustomKitPage').then(m => ({ default: m.CustomKitPage })));
const KitLibraryPage = lazy(() => import('./pages/CustomKitPage').then(m => ({ default: m.KitLibraryPage })));
const SharedKitPage = lazy(() => import('./pages/CustomKitPage').then(m => ({ default: m.SharedKitPage })));
const KitPage = lazy(() => import('./pages/KitPage'));
const CatalogPage = lazy(() => import('./pages/CatalogPage'));
const ProductDetailsPage = lazy(() => import('./pages/ProductDetailsPage'));
const WishlistPage = lazy(() => import('./pages/WishlistPage'));
const CartPage = lazy(() => import('./pages/CartPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const OrderConfirmationPage = lazy(() => import('./pages/OrderConfirmationPage'));
const OrderHistoryPage = lazy(() => import('./pages/OrderHistoryPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

export default function App() {
  return (
    <AuthProvider>
      <RecommendationProvider>
      <CartProvider>
      <WishlistProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootLayout />}>
              <Route index element={<HomePage />} />
              <Route path="flash-sales" element={<FlashDealsPage />} />
              <Route path="admin/flash-sales" element={<ProtectedRoute requireAdmin={true}><FlashSalesPage /></ProtectedRoute>} />
              <Route path="kit" element={<KitPage />} />
              <Route path="kit/studio" element={<CustomKitPage />} />
              <Route path="kit/community" element={<KitLibraryPage key="community" />} />
              <Route path="kit/mine" element={<ProtectedRoute><KitLibraryPage key="mine" mine /></ProtectedRoute>} />
              <Route path="kit/shared/:id" element={<SharedKitPage />} />
              <Route path="products" element={<CatalogPage />} />
              <Route path="products/:id" element={<ProductDetailsPage />} />
              <Route path="cart" element={<CartPage />} />
              <Route path="wishlist" element={<WishlistPage />} />
              <Route
                path="checkout"
                element={
                  <ProtectedRoute>
                    <CheckoutPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="orders"
                element={
                  <ProtectedRoute>
                    <OrderHistoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="orders/:id"
                element={
                  <ProtectedRoute>
                    <OrderConfirmationPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="admin"
                element={
                  <ProtectedRoute requireAdmin={true}>
                    <AdminDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route path="login" element={<LoginPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route
                path="profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </WishlistProvider>
      </CartProvider>
      </RecommendationProvider>
    </AuthProvider>
  );
}
