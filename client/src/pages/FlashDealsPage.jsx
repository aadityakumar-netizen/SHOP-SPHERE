import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { FlashShelf } from '../components/FlashSale';
export default function FlashDealsPage() {
  return <div className="space-y-6 pb-8">
    <nav className="flex items-center gap-2 text-sm text-slate-600" aria-label="Breadcrumb"><Link to="/">Home</Link><ChevronRight size={15}/><span>Flash sales</span></nav>
    <header><h1 className="text-4xl font-bold tracking-tight">Limited-time deals</h1><p className="mt-2 text-slate-600">Special prices for limited quantities. Current prices and stock are confirmed at checkout.</p></header>
    <FlashShelf/>
  </div>;
}
