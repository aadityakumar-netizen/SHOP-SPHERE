import React, { useEffect, useState } from 'react';
import { Check, Search, SlidersHorizontal, Star, X } from 'lucide-react';
import { PRICE_PRESETS, RATING_OPTIONS, priceInput, validatePriceRange } from '../utils/catalogDiscovery';

export default function ProductFilters({ state, categories, onChange, onReset, categoryError, onRetryCategories, open, onToggle, count }) {
  const [min, setMin] = useState(priceInput(state.min));
  const [max, setMax] = useState(priceInput(state.max));
  const [priceError, setPriceError] = useState('');
  useEffect(() => { setMin(priceInput(state.min)); setMax(priceInput(state.max)); setPriceError(''); }, [state.min, state.max]);
  const applyPrice = e => {
    e.preventDefault();
    const value = validatePriceRange(min.trim(), max.trim());
    if (value.error) { setPriceError(value.error); return; }
    setPriceError('');
    onChange({ min: value.min, max: value.max });
  };
  const categoryOptions = ['all', ...categories.filter(cat => cat.toLowerCase() !== 'all')];
  if (!categoryOptions.some(cat => cat.toLowerCase() === state.category.toLowerCase())) categoryOptions.push(state.category);
  return (
    <aside className="ss-catalog-filter-shell" aria-label="Product filters">
      <button type="button" className="ss-catalog-filter-toggle" aria-expanded={open} aria-controls="catalog-filter-panel" onClick={onToggle}>
        <SlidersHorizontal size={19} /> Filters {count > 0 && <span className="ss-filter-count">{count}</span>}<span className="ml-auto">{open ? 'Hide' : 'Show'}</span>
      </button>
      <div id="catalog-filter-panel" className={`ss-catalog-filter-panel ${open ? 'ss-catalog-filter-panel--open' : ''}`}>
        <div className="ss-catalog-filter-heading"><h2><SlidersHorizontal size={20} /> Filters</h2><button type="button" onClick={() => { setMin(''); setMax(''); setPriceError(''); onReset(); }} className="ss-catalog-link">Reset all</button></div>
        <div className="ss-catalog-filter-group">
          <label className="ss-catalog-label" htmlFor="catalog-search">Search catalogue</label>
          <div className="ss-catalog-search"><Search size={17} aria-hidden="true" /><input id="catalog-search" type="search" maxLength={120} placeholder="Search catalogue" value={state.search} onChange={e => onChange({search:e.target.value}, {replace:true})} />{state.search && <button type="button" aria-label="Clear catalogue search" onClick={() => onChange({search:''})}><X size={16} /></button>}</div>
        </div>
        <fieldset className="ss-catalog-filter-group">
          <legend>Category</legend>
          <div className="ss-catalog-category-options">
            {categoryOptions.map(cat => <label key={cat} className="ss-catalog-radio"><input type="radio" name="catalog-category" checked={state.category.toLowerCase() === cat.toLowerCase()} onChange={() => onChange({category:cat})} /><span>{cat === 'all' ? 'All products' : cat}</span></label>)}
          </div>
          {categoryError && <p className="ss-catalog-filter-note">Couldn't load categories. <button type="button" className="ss-catalog-link" onClick={onRetryCategories}>Retry</button></p>}
        </fieldset>
        <form className="ss-catalog-filter-group" onSubmit={applyPrice}>
          <h3>Price range</h3>
          <div className="ss-catalog-price-inputs">
            <label>Min (₹)<input value={min} inputMode="decimal" maxLength={11} placeholder="0" onChange={e => setMin(e.target.value)} aria-invalid={Boolean(priceError)} /></label>
            <label>Max (₹)<input value={max} inputMode="decimal" maxLength={11} placeholder="Any" onChange={e => setMax(e.target.value)} aria-invalid={Boolean(priceError)} /></label>
          </div>
          {priceError && <p className="ss-catalog-price-error" role="alert">{priceError}</p>}
          <button type="submit" className="ss-button ss-button--secondary ss-button--sm w-full">Apply price</button>
          <div className="ss-catalog-presets" aria-label="Quick price ranges">
            {PRICE_PRESETS.map(preset => <button type="button" key={preset.label} aria-pressed={state.min === preset.min && state.max === preset.max} onClick={() => { setMin(priceInput(preset.min)); setMax(priceInput(preset.max)); setPriceError(''); onChange({ min:preset.min,max:preset.max }); }}>{preset.label}</button>)}
            {(state.min != null || state.max != null) && <button type="button" onClick={() => onChange({min:null,max:null})}>Any price</button>}
          </div>
        </form>
        <fieldset className="ss-catalog-filter-group">
          <legend>Rating</legend>
          {RATING_OPTIONS.map(rating => <label className="ss-catalog-radio" key={rating}><input type="radio" name="catalog-rating" checked={state.rating === rating} onChange={() => onChange({rating})} />{rating ? <><Star size={16} className="text-amber-600 fill-amber-400" /><span>{rating}+ stars</span></> : <span>Any rating</span>}</label>)}
        </fieldset>
        <div className="ss-catalog-filter-group ss-catalog-filter-last">
          <h3>Availability</h3>
          <label className="ss-catalog-check"><input type="checkbox" checked={state.stock} onChange={e => onChange({stock:e.target.checked})} /><span>In stock only</span><Check size={15} className="ss-catalog-check-mark" /></label>
        </div>
        <button type="button" className="ss-button ss-button--primary ss-catalog-mobile-done" onClick={onToggle}>View results</button>
      </div>
    </aside>
  );
}
