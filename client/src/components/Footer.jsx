import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, ArrowUpRight, Layers, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../design/primitives';

export default function Footer() {
  return (
    <footer className="ss-footer mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-6">
        <div className="ss-footer-main">
          <div className="ss-footer-brand">
            <Link to="/" aria-label="ShopSphere home"><BrandLogo tone="dark" /></Link>
            <p>Discover useful tech. Build a setup that fits your budget.</p>
            <Link className="ss-footer-kit" to="/kit"><Layers size={17} /> Build your kit <ArrowUpRight size={15} /></Link>
          </div>
          <nav aria-label="Explore ShopSphere" className="ss-footer-links">
            <h2>Explore</h2>
            <Link to="/products">All products</Link>
            <Link to="/kit">Smart Kit Builder</Link>
            <Link to="/">Discover recommendations</Link>
          </nav>
          <nav aria-label="Your ShopSphere account" className="ss-footer-links">
            <h2>Your account</h2>
            <Link to="/profile">Profile & settings</Link>
            <Link to="/orders">Orders</Link>
            <Link to="/cart">Shopping cart</Link>
            <Link to="/wishlist">Wishlist</Link>
            <a href="/privacy.html">Privacy &amp; data</a>
          </nav>
          <button type="button" className="ss-footer-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Back to top <ArrowUp size={17} /></button>
        </div>
        <div className="ss-footer-bottom">
          <p className="ss-footer-credit">© 2026 ShopSphere · Designed &amp; Developed by <a href="https://aditya-portfolio-six-silk.vercel.app/" target="_blank" rel="noopener noreferrer">Aditya Kumar</a></p>
          <span><ShieldCheck size={15} /> Demo storefront · Razorpay test mode</span>
        </div>
      </div>
    </footer>
  );
}
