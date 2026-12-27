import React, { useState } from 'react';
import { ArrowUpRight, ArrowLeft, Check, Layers, Search, ShoppingBag, ShieldCheck, Heart, Headphones, ChevronRight, Plus, RotateCcw } from 'lucide-react';
import { Badge, BrandLogo, Button, Field, Surface } from './primitives';

const colors = [
  { name: 'Midnight', hex: '#101C2C', color: 'rgb(var(--ss-navy))', light: true },
  { name: 'Signature teal', hex: '#0F766E', color: 'rgb(var(--ss-brand-700))', light: true },
  { name: 'Mint', hex: '#CCFBF1', color: 'rgb(var(--ss-brand-100))' },
  { name: 'Cloud', hex: '#F8FAFC', color: 'rgb(var(--ss-cloud))' },
  { name: 'Pure white', hex: '#FFFFFF', color: 'rgb(var(--ss-white))' },
  { name: 'Offer amber', hex: '#F59E0B', color: 'rgb(var(--ss-offer))' },
];

export default function DesignSystemPage() {
  const [query, setQuery] = useState('');
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [selected, setSelected] = useState('Audio');
  const [count, setCount] = useState(0);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState('');
  const invalid = submitted && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  return (
    <div className="min-h-screen bg-sphere-cloud text-sphere-navy">
      <header className="border-b border-sphere-line bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-4 flex flex-wrap gap-3 items-center justify-between">
          <BrandLogo />
          <a href="/" className="ss-button ss-button--secondary ss-button--sm"><ArrowLeft size={16} /> Storefront</a>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-8">
        <div className="grid lg:grid-cols-[1.55fr_1fr] gap-4">
          <section className="rounded-sphere bg-sphere-navy text-white p-6 sm:p-10 min-w-0 relative overflow-hidden flex flex-col justify-between min-h-[285px]">
            <div aria-hidden="true" className="absolute pointer-events-none right-[-100px] bottom-[-150px] w-96 h-96 rounded-full border border-brand-300/20" />
            <div aria-hidden="true" className="absolute pointer-events-none right-[-40px] bottom-[-90px] w-72 h-72 rounded-full border border-brand-300/20" />
            <div className="relative">
              <p className="text-brand-300 text-xs font-bold tracking-widest uppercase">ShopSphere design system</p>
              <h1 className="mt-5 text-4xl sm:text-5xl font-bold tracking-tight leading-[1.12] max-w-lg">Discover smarter.<br />Shop better.</h1>
              <p className="mt-4 text-slate-300 text-sm sm:text-base max-w-md leading-relaxed">A premium technology marketplace with a connected, thoughtful shopping experience.</p>
            </div>
            <div className="relative mt-8"><BrandLogo tone="dark" size="lg" /></div>
          </section>
          <section className="rounded-sphere bg-brand-100 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="flex justify-between items-start">
              <Badge>Brand identity</Badge>
              <img src="/shopsphere-mark.svg" alt="" width="72" height="72" />
            </div>
            <div>
              <BrandLogo size="lg" />
              <p className="mt-4 text-sm text-brand-900 leading-relaxed">An orbital symbol, distinctive teal and a clear wordmark. One identity across the entire store.</p>
            </div>
            <p className="text-xs text-brand-900 font-bold">Phase 1–2 · Preview only</p>
          </section>
        </div>

        <Surface as="section" className="p-5 sm:p-8">
          <h2 className="text-xl sm:text-2xl font-bold">Colour and typography</h2>
          <p className="mt-1 text-sm text-sphere-muted">Teal for actions, amber for offers and guidance. Neutral surfaces keep products in focus.</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-6">
            {colors.map(({name, hex, color, light}) => (
              <div key={name} className="rounded-xl overflow-hidden border border-sphere-line">
                <div className="h-20 sm:h-24 flex items-end p-3" style={{background:color, color:light?'#fff':'#101c2c'}}>
                  <span className="text-xs font-bold">{hex}</span>
                </div>
                <div className="p-3 text-xs sm:text-sm font-bold">{name}</div>
              </div>
            ))}
          </div>
          <div className="grid md:grid-cols-2 gap-5 border-t border-sphere-line mt-7 pt-6">
            <div><p className="text-xs text-sphere-muted font-bold">MANROPE · HEADINGS</p><p className="font-display text-3xl sm:text-4xl tracking-tight font-bold mt-3">Technology for your everyday.</p></div>
            <div><p className="text-xs text-sphere-muted font-bold">INTER · BODY</p><p className="mt-3 text-base leading-relaxed">Find your next favourite, explore your interests and build a setup that fits your budget.</p><p className="mt-3 text-lg font-bold tabular-nums">₹12,499.00</p></div>
          </div>
        </Surface>

        <div className="grid lg:grid-cols-2 gap-4 items-start">
          <Surface as="section" className="p-5 sm:p-8 space-y-5">
            <h2 className="text-xl font-bold">Actions and states</h2>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setMessage('Primary action selected.')}><ShoppingBag size={17}/> Add to cart</Button>
              <Button variant="secondary" onClick={() => setMessage('Secondary action selected.')}>Explore <ArrowUpRight size={16}/></Button>
              <Button variant="ghost" onClick={() => {setMessage(''); setCount(0);setSaved(false);}}><RotateCcw size={16}/> Reset demo</Button>
              <Button disabled>Unavailable</Button>
            </div>
            <div className="min-h-[24px] text-sm text-brand-800" role="status">{message}</div>
            <div className="flex flex-wrap gap-2">
              <Badge><Layers size={14}/> Personalised</Badge>
              <Badge tone="success"><Check size={14}/> Available</Badge>
              <Badge tone="warning">Low stock</Badge>
              <Badge tone="danger">Unavailable</Badge>
              <Badge tone="neutral">Paused</Badge>
            </div>
            <div className="border-t border-sphere-line pt-5">
              <h3 className="font-bold text-sm mb-2">Selection controls</h3>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Sample categories">
                {['Audio','Electronics','Wearables'].map(c => (
                  <Button key={c} size="sm" variant={selected===c?'primary':'secondary'} aria-pressed={selected===c} onClick={()=>setSelected(c)}>{c}</Button>
                ))}
              </div>
            </div>
          </Surface>
          <Surface as="section" className="p-5 sm:p-8 space-y-5">
            <h2 className="text-xl font-bold">Forms and feedback</h2>
            <form onSubmit={e=>{e.preventDefault();setSubmitted(true);}} noValidate className="space-y-4">
              <Field id="design-email" type="email" label="Email address" placeholder="name@example.com" value={email} onChange={e=>{setEmail(e.target.value);setSubmitted(false);}} error={invalid?'Enter a valid email address.':undefined} hint="Sample form only. No information is sent."/>
              <Button type="submit" variant="secondary">Validate example <ChevronRight size={16}/></Button>
              {submitted && !invalid && <p role="status" className="text-sm text-brand-800 flex items-center gap-2"><ShieldCheck size={17}/> Valid email format.</p>}
            </form>
            <div className="border-t border-sphere-line pt-4">
              <form onSubmit={e=>{e.preventDefault();setMessage(query.trim()? 'Example search: '+query.trim():'Enter a search term.');}} className="flex gap-2">
                <input className="ss-input min-w-0 flex-1" aria-label="Sample search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search products" />
                <Button size="sm" type="submit" aria-label="Run example search"><Search size={19}/></Button>
              </form>
            </div>
          </Surface>
        </div>

        <Surface as="section" className="p-5 sm:p-8">
          <div className="grid md:grid-cols-[1fr_1.15fr] gap-6 items-center">
            <div>
              <h2 className="text-xl font-bold">Commerce components</h2>
              <p className="text-sm text-sphere-muted leading-relaxed mt-2">A sample tile shows product hierarchy, selection and feedback. The existing catalogue will use real product data when the storefront is connected.</p>
              <p className="mt-3 text-xs text-sphere-muted">Interactive prototype · not a real product or cart.</p>
            </div>
            <div className="border border-sphere-line rounded-sphere p-4 max-w-xl w-full grid grid-cols-[100px_minmax(0,1fr)] gap-4 items-center">
              <div className="rounded-xl bg-brand-50 h-28 flex items-center justify-center"><Headphones className="text-brand-800" size={52} strokeWidth={1.35}/></div>
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2"><p className="text-xs text-sphere-muted">Audio · sample</p>
                  <button type="button" className="ss-button ss-button--secondary ss-button--sm !p-2" aria-label={saved?'Remove sample from saved':'Save sample'} aria-pressed={saved} onClick={()=>setSaved(v=>!v)}><Heart size={17} fill={saved?'currentColor':'none'}/></button>
                </div>
                <h3 className="font-bold text-sm sm:text-base">Wireless headphones</h3>
                <p className="font-bold text-lg mt-1">₹7,999</p>
                <Button size="sm" className="mt-2 w-full" onClick={()=>setCount(n=>n+1)}><Plus size={16}/>{count ? `Added · ${count}` : 'Quick add'}</Button>
              </div>
            </div>
          </div>
        </Surface>
        <p className="text-xs text-sphere-muted text-center">This gallery contains demonstration controls only. No database, account or payment requests are made.</p>
      </main>
    </div>
  );
}
