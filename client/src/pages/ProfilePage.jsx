import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../utils/formatters';
import { useRecommendations } from '../context/RecommendationContext';
import {
  User,
  Mail,
  Shield,
  Calendar,
  LogOut,
  ShoppingBag,
  Package,
  ShieldCheck,
  Lock,
} from 'lucide-react';

export default function ProfilePage() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const { personalizationEnabled, setPersonalizationEnabled, clearHistory } = useRecommendations();
  const [privacyStatus, setPrivacyStatus] = useState(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);

  const handleTogglePersonalization = async () => {
    setPrivacyBusy(true);
    setPrivacyStatus(null);
    try {
      const next = !personalizationEnabled;
      await setPersonalizationEnabled(next);
      setPrivacyStatus(next ? 'Personalized recommendations enabled.' : 'Personalized tracking paused. Showing popular items instead.');
    } catch {
      setPrivacyStatus('Could not update preference right now.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleClearRecHistory = async () => {
    setPrivacyBusy(true);
    setPrivacyStatus(null);
    try {
      await clearHistory();
      setPrivacyStatus('Recommendation history cleared. Past activity will no longer influence recommendations.');
    } catch {
      setPrivacyStatus('Could not clear history right now.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/', { replace: true });
  };

  if (!user) return null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
          Your Account
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Manage your personal details, order history, and preferences
        </p>
      </div>

      {/* Account Shortcuts Grid (Amazon style) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {/* Your Orders */}
        <Link
          to="/orders"
          className="p-5 bg-white rounded-lg border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all flex items-start gap-3.5 group"
        >
          <div className="w-10 h-10 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100 group-hover:bg-amber-400 group-hover:text-slate-950 transition-colors">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 group-hover:text-amber-800 transition-colors">
              Your Orders
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Track packages, view past purchases, and check receipts
            </p>
          </div>
        </Link>

        {/* Storefront Products */}
        <Link
          to="/products"
          className="p-5 bg-white rounded-lg border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all flex items-start gap-3.5 group"
        >
          <div className="w-10 h-10 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100 group-hover:bg-amber-400 group-hover:text-slate-950 transition-colors">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 group-hover:text-amber-800 transition-colors">
              Continue Shopping
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Explore featured electronics, audio essentials, and tech gear
            </p>
          </div>
        </Link>

        {/* Admin Dashboard if Admin */}
        {isAdmin && (
          <Link
            to="/admin"
            className="p-5 bg-white rounded-lg border border-amber-300 hover:border-amber-400 hover:shadow-sm transition-all flex items-start gap-3.5 group"
          >
            <div className="w-10 h-10 rounded-md bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 border border-amber-200 group-hover:bg-amber-400 group-hover:text-slate-950 transition-colors">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 group-hover:text-amber-800 transition-colors">
                Admin Dashboard
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Manage inventory stock, add products, and update orders
              </p>
            </div>
          </Link>
        )}
      </div>

      {/* Profile Details Card */}
      <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Personal Information</h2>
          <button
            type="button"
            onClick={handleLogout}
            className="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1 hover:underline"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 bg-slate-50 rounded-md border border-slate-200 space-y-1">
            <span className="text-slate-500 flex items-center gap-1.5 font-medium">
              <User className="w-3.5 h-3.5 text-slate-400" /> Full Name
            </span>
            <p className="text-sm font-bold text-slate-900">{user.name}</p>
          </div>

          <div className="p-3 bg-slate-50 rounded-md border border-slate-200 space-y-1">
            <span className="text-slate-500 flex items-center gap-1.5 font-medium">
              <Mail className="w-3.5 h-3.5 text-slate-400" /> Email Address
            </span>
            <p className="text-sm font-bold text-slate-900">{user.email}</p>
          </div>

          <div className="p-3 bg-slate-50 rounded-md border border-slate-200 space-y-1">
            <span className="text-slate-500 flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-400" /> Account Type
            </span>
            <p className="text-sm font-bold text-slate-900 capitalize">
              {isAdmin ? 'Administrator' : 'Customer Account'}
            </p>
          </div>

          <div className="p-3 bg-slate-50 rounded-md border border-slate-200 space-y-1">
            <span className="text-slate-500 flex items-center gap-1.5 font-medium">
              <Calendar className="w-3.5 h-3.5 text-slate-400" /> Member Since
            </span>
            <p className="text-sm font-bold text-slate-900">{formatDate(user.createdAt)}</p>
          </div>
        </div>
      </div>

      {/* Personalization & Privacy Card */}
      <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="pb-3 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Personalization &amp; Privacy</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Control how ShopSphere tailors product recommendations. Guest sessions are reset on sign-in and never merged into your account.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 rounded-md border border-slate-200">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Personalized Recommendations
            </p>
            <p className="text-xs text-slate-500">
              {personalizationEnabled
                ? 'Active — using your views, searches, cart activity, and eligible orders.'
                : 'Paused — browsing activity is not tracked and popular picks are shown.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={personalizationEnabled}
            onClick={handleTogglePersonalization}
            disabled={privacyBusy}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors disabled:opacity-50 ${
              personalizationEnabled
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
            }`}
          >
            {personalizationEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Clearing history deletes your tracked interactions and hides earlier orders from personalization without affecting your order receipts.
          </p>
          <button
            type="button"
            onClick={handleClearRecHistory}
            disabled={privacyBusy}
            className="shrink-0 px-4 py-2 rounded-md text-xs font-semibold border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors disabled:opacity-50"
          >
            Clear History
          </button>
        </div>

        {privacyStatus && (
          <p className="text-xs font-medium text-emerald-700" role="status">
            {privacyStatus}
          </p>
        )}
      </div>
    </div>
  );
}
