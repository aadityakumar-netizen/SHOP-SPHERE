import React from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ShieldAlert, ArrowLeft, Loader2 } from 'lucide-react';

export default function ProtectedRoute({ children, requireAdmin = false }) {
  const { loading, isAuthenticated, isAdmin } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center space-y-3" role="status" aria-busy="true">
        <Loader2 className="w-8 h-8 text-brand-700 animate-spin" />
        <p className="text-sm text-slate-600 font-medium">Authenticating session...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    // Redirect to login page and preserve return path
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="ss-surface max-w-md mx-auto my-12 p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">Access Denied (403)</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          This area requires Administrator privileges. You are currently logged in as a standard Customer account.
        </p>
        <div className="pt-2">
          <Link
            to="/"
            className="ss-button ss-button--primary ss-button--md"
          >
            <ArrowLeft className="w-4 h-4" /> Return to Storefront
          </Link>
        </div>
      </div>
    );
  }

  return children;
}
