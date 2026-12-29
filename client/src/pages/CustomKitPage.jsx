import '../design/kit.css';
import '../design/customKit.css';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Bookmark, Camera, Check, Copy, Globe, Laptop, Layers, Lock, Plus, RefreshCw, Search, ShoppingCart, Trash2, Watch, X } from 'lucide-react';
import { Button, Surface } from '../design/primitives';
import { PurchaseImage } from '../components/PurchaseSummary';
import { useFlashRefresh } from '../components/FlashSale';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import productService from '../services/productService';
import { kitService } from '../services/kitService';
import { KIT_MAX_ITEMS, kitPayload, kitQuote, kitTemplates, makeTemplate } from '../utils/customKit';
import { readBudget } from '../utils/kit';
import { formatCurrency } from '../utils/formatters';

const money = n => formatCurrency(n).replace(/\.00$/, '');
const sharedPath = id => '/kit/shared/' + id;
const editPath = id => '/kit/studio?edit=' + id;
const draftKey = 'shopsphere_new_kit_draft';
const initial = { name: '', description: '', amount: '10000', items: [], isPublic: false };
const itemOf = product => ({ productId: product._id, name: product.name });
const fromKit = (kit, copy = false) => ({
  name: kit.name, description: kit.description, amount: String(kit.budgetPaise / 100),
  items: kit.items, isPublic: copy ? false : kit.isPublic,
});
const templateIcons = [Laptop, Camera, Watch];
function KitHeader({ title, children }) {
  return <header className="ss-custom-heading"><div><Link to="/kit" className="ss-kit-link"><Layers size={16}/> Smart Kit Builder</Link><h1>{title}</h1></div>
    <nav aria-label="Kit navigation"><Link to="/kit/studio">Create kit</Link><Link to="/kit/community">Explore kits</Link><Link to="/kit/mine">My kits</Link>{children}</nav></header>;
}
function ErrorNotice({ message }) { return message ? <p className="ss-custom-error" role="alert">{message}</p> : null; }
function ShareLink({ id }) {
  const url = window.location.origin + sharedPath(id);
  const [copied, setCopied] = useState(false);
  return <div className="ss-custom-share"><label htmlFor="kit-share-url">Public share link</label><div><input id="kit-share-url" className="ss-input" value={url} readOnly onFocus={e => e.target.select()}/>
    <Button variant="secondary" size="sm" onClick={async () => {
      try { await navigator.clipboard.writeText(url); setCopied(true); }
      catch { document.getElementById('kit-share-url')?.select(); setCopied(false); }
    }}>{copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? 'Copied' : 'Copy'}</Button></div>
    <Link className="ss-kit-link" to={sharedPath(id)}>View public kit <ArrowRight size={16}/></Link></div>;
}

function useCatalogue() {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const request = useRef(null);
  async function refresh() {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError('');
    try {
      const products = await productService.getKitCatalog({ signal: controller.signal });
      if (!controller.signal.aborted) setCatalog(products);
    } catch { if (!controller.signal.aborted) setError('Current prices could not be confirmed. Refresh to try again.'); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }
  useEffect(() => { refresh(); return () => request.current?.abort(); }, []);
  useFlashRefresh(catalog || [], () => { if (!loading) refresh(); }, 60000);
  return { catalog, error, loading, refresh };
}

function Quote({ quote, amount, loading, error }) {
  const budget = readBudget(amount);
  return <div className="ss-custom-quote" aria-live="polite">
    <div><span>Budget</span><strong>{budget ? money(budget) : '—'}</strong></div>
    <div><span>{loading ? 'Checking prices…' : error ? 'Last seen total' : 'Catalogue total'}</span><strong>{quote.total == null ? '—' : money(quote.total)}</strong></div>
    {budget && quote.total != null && <div className={quote.total > budget ? 'ss-custom-over' : ''}><span>{quote.total > budget ? 'Over budget' : 'Remaining'}</span><strong>{money(Math.abs(budget - quote.total))}</strong></div>}
  </div>;
}
function KitItems({ quote, onRemove }) {
  return <ul className="ss-custom-items">{quote.rows.map(row => <li key={row.productId}>
    <PurchaseImage product={row.product || {}}/>
    <div><strong>{row.product ? <Link to={'/products/' + encodeURIComponent(row.product.slug || row.product._id)}>{row.product.name}</Link> : row.name}</strong>
      <small>{row.product?.category || 'No longer in catalogue'}{row.product && !row.available ? ' · Unavailable' : ''}</small></div>
    <span>{row.product ? money(row.product.pricePaise) : '—'}</span>
    {onRemove && <button type="button" className="ss-custom-icon-button" aria-label={'Remove ' + row.name} onClick={() => onRemove(row.productId)}><X size={18}/></button>}
  </li>)}</ul>;
}

function Studio({ location }) {
  const [params] = useSearchParams(), edit = params.get('edit'), copy = params.get('from'), templateId = params.get('template');
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { cartItems, addKit } = useCart();
  const liveCart = useRef({ cartItems, addKit }); liveCart.current = { cartItems, addKit };
  const catalogue = useCatalogue();
  const [draft, setDraft] = useState(initial), [ready, setReady] = useState(false);
  const [sourceError, setSourceError] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false), [saved, setSaved] = useState(null), [search, setSearch] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const initialized = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (initialized.current || (edit && authLoading)) return;
    if (edit && !user) return;
    if (templateId && !catalogue.catalog) return;
    const controller = new AbortController();
    async function load() {
      try {
        if (edit || copy) {
          const result = edit ? await kitService.get(edit, controller.signal) : await kitService.shared(copy, controller.signal);
          if (controller.signal.aborted) return;
          setDraft(fromKit(result.kit, !edit)); if (edit) setSaved(result.kit);
        } else if (templateId) {
          const template = kitTemplates.find(t => t.id === templateId);
          if (!template) throw new Error('Template not found.');
          const result = makeTemplate(template, catalogue.catalog);
          setDraft({ ...initial, name: template.name, description: template.description, amount: result.budget, items: result.products.map(itemOf) });
          if (result.missing.length) setNotice('Currently unavailable template items: ' + result.missing.join(', ') + '. You can add alternatives.');
        } else {
          let restored;
          try {
            const raw = sessionStorage.getItem(draftKey);
            if (raw) { restored = JSON.parse(raw); sessionStorage.removeItem(draftKey); }
          } catch { /* storage can be disabled */ }
          if (restored && Array.isArray(restored.items)) setDraft({ ...initial, ...restored, isPublic: false });
          else if (location.state?.picks) setDraft({ ...initial, items: location.state.picks, amount: location.state.amount || initial.amount });
        }
        if (!controller.signal.aborted) { initialized.current = true; setReady(true); }
      } catch (e) { if (!controller.signal.aborted) setSourceError(e.status === 404 ? 'Kit not found or no longer shared.' : 'Could not open this kit. Try again.'); }
    }
    load(); return () => controller.abort();
  }, [edit, copy, templateId, catalogue.catalog, user, authLoading, location.state]);

  const quote = kitQuote(draft.items, catalogue.catalog || [], cartItems);
  const payload = kitPayload(draft);
  const change = patch => { setDraft(old => ({ ...old, ...patch })); setError(''); setNotice(''); };
  const selected = new Set(draft.items.map(item => item.productId));
  const matches = (catalogue.catalog || []).filter(p => !selected.has(p._id) && (p.name + ' ' + p.category).toLowerCase().includes(search.trim().toLowerCase()));
  const [visible, setVisible] = useState(12);
  const authLink = { from: { pathname: '/kit/studio', search: edit ? location.search : '' } };
  function retainGuestDraft() {
    if (!edit) try { sessionStorage.setItem(draftKey, JSON.stringify({ ...draft, isPublic:false })); } catch { /* storage blocked */ }
  }
  async function save(event) {
    event.preventDefault(); if (!payload || !user || working) return;
    setWorking(true); setError(''); setNotice('');
    try {
      const kit = await kitService.save(payload, edit);
      if (!mounted.current) return;
      if (!edit) navigate(editPath(kit.id), { replace: true });
      else { setSaved(kit); setDraft(fromKit(kit)); setNotice('Kit saved.'); }
    } catch (e) { if (mounted.current) setError(e.status && e.status < 500 ? e.message : 'Could not save your kit. Try again.'); }
    finally { if (mounted.current) setWorking(false); }
  }
  async function remove() {
    setWorking(true); setError('');
    try { await kitService.remove(edit); if (mounted.current) navigate('/kit/mine', { replace: true }); }
    catch { if (mounted.current) setError('Could not delete your kit. Try again.'); }
    finally { if (mounted.current) setWorking(false); }
  }
  async function add() {
    if (!quote.available || working || catalogue.loading || catalogue.error || !readBudget(draft.amount) ||
        quote.total > readBudget(draft.amount)) return;
    setWorking(true); setError('');
    try {
      const latest = await productService.getKitCatalog();
      if (!mounted.current) return;
      if (liveCart.current.addKit(quote.rows.map(row => row.product), latest)) navigate('/cart');
      else { setError('Prices or stock changed. Your cart is unchanged. Review current prices before adding.'); catalogue.refresh(); }
    } catch { if (mounted.current) setError('Could not check stock. Your cart is unchanged.'); }
    finally { if (mounted.current) setWorking(false); }
  }
  const canAdd = quote.available && !catalogue.loading && !catalogue.error && readBudget(draft.amount) && quote.total <= readBudget(draft.amount);
  return <div className="ss-kit ss-custom-kit">
    <KitHeader title={edit ? 'Edit your kit' : copy ? 'Customize a copy' : 'Build a custom kit'}/>
    {edit && !authLoading && !user ? <Surface className="ss-custom-empty"><p>Sign in to view and edit your kits.</p><Link className="ss-button ss-button--primary ss-button--md" to="/login" state={authLink}>Sign in</Link></Surface>
    : sourceError ? <Surface className="ss-custom-empty"><ErrorNotice message={sourceError}/><Link className="ss-kit-link" to="/kit/community">Explore other kits</Link></Surface>
    : !ready || !catalogue.catalog ? <Surface className="ss-custom-empty" role="status"><p>{catalogue.error || 'Loading kit and catalogue…'}</p>{catalogue.error && <Button onClick={catalogue.refresh}>Retry</Button>}</Surface>
    : <div className="ss-custom-layout">
      <Surface className="ss-custom-panel" id="custom-catalogue">
        <div className="ss-custom-title-row"><h2>Add products</h2><a href="#custom-kit-summary" className="ss-kit-link ss-custom-jump">View kit</a></div><p className="ss-kit-muted">Choose up to {KIT_MAX_ITEMS} different items, including products in the same category.</p>
        <label className="ss-custom-search"><Search size={18}/><input value={search} onChange={e => { setSearch(e.target.value); setVisible(12); }} placeholder="Find products or categories" aria-label="Find products or categories"/></label>
        <div className="ss-custom-catalog">{matches.slice(0, visible).map(product => <div key={product._id} className="ss-custom-product">
          <PurchaseImage product={product}/><div><strong>{product.name}</strong><small>{product.category} · {money(product.pricePaise)}{product.stock <= 0 ? ' · Out of stock' : ''}</small></div>
          <button type="button" className="ss-custom-icon-button" aria-label={'Add ' + product.name} disabled={working || draft.items.length >= KIT_MAX_ITEMS}
            onClick={() => change({ items: [...draft.items, itemOf(product)] })}><Plus size={20}/></button>
        </div>)}{!matches.length && <p className="ss-kit-muted">No matching unselected products.</p>}</div>
        {matches.length > visible && <Button variant="secondary" onClick={() => setVisible(v => v + 12)}>Show more</Button>}
      </Surface>
      <Surface className="ss-custom-panel ss-custom-order" id="custom-kit-summary">
        <form onSubmit={save}>
          <fieldset disabled={working}>
            <div className="ss-custom-title-row"><h2>Your kit</h2><span>{draft.items.length}/{KIT_MAX_ITEMS} items</span></div><a href="#custom-catalogue" className="ss-kit-link ss-custom-jump"><Plus size={15}/> Choose products</a>
            <label className="ss-kit-label" htmlFor="custom-name">Kit name</label><input id="custom-name" className="ss-input" value={draft.name} onChange={e => change({ name: e.target.value })} maxLength={80} required placeholder="e.g. My work-from-home setup"/>
            <label className="ss-kit-label" htmlFor="custom-description">Description (optional)</label><textarea id="custom-description" className="ss-input" rows={2} value={draft.description} onChange={e => change({ description: e.target.value })} maxLength={500} placeholder="What is this kit for?"/>
            <label className="ss-kit-label" htmlFor="custom-budget">Budget (₹)</label><input id="custom-budget" className="ss-input" inputMode="decimal" maxLength={13} value={draft.amount} onChange={e => change({ amount: e.target.value.replaceAll(',', '') })} required/>
            <Quote quote={quote} amount={draft.amount} {...catalogue}/>
            <div className="ss-custom-title-row"><span>Current catalogue · excludes delivery</span><button type="button" className="ss-kit-link" onClick={catalogue.refresh} disabled={catalogue.loading}><RefreshCw size={14}/> Refresh prices</button></div>
            <ErrorNotice message={catalogue.error}/>
            {draft.items.length ? <KitItems quote={quote} onRemove={id => change({ items: draft.items.filter(item => item.productId !== id) })}/> : <p className="ss-custom-empty">Add products to start your kit.</p>}
            <label className="ss-custom-visibility"><input type="checkbox" checked={draft.isPublic} onChange={e => change({ isPublic: e.target.checked })}/>{draft.isPublic ? <Globe size={18}/> : <Lock size={18}/>}<span><strong>Publish to the community</strong><small>Public kits can be viewed and copied by anyone. Keep unchecked for a private kit.</small></span></label>
            <ErrorNotice message={error}/>{notice && <p className="ss-custom-notice" role="status">{notice}</p>}
            <div className="ss-custom-actions">{user ? <Button type="submit" disabled={!payload || working}><Bookmark size={17}/>{working ? 'Working…' : 'Save kit'}</Button> :
              <Link to="/login" state={authLink} onClick={retainGuestDraft} className="ss-button ss-button--primary ss-button--md">Sign in to save</Link>}
              <Button variant="secondary" onClick={add} disabled={!canAdd || working}><ShoppingCart size={17}/> Add kit to cart</Button></div>
            {saved?.isPublic && <ShareLink id={saved.id}/>}
            {edit && saved && <div className="ss-custom-delete">{confirmDelete ? <><span>Delete this kit permanently?</span><Button variant="secondary" onClick={remove}>Confirm delete</Button><Button variant="secondary" onClick={() => setConfirmDelete(false)}>Cancel</Button></> :
              <button type="button" className="ss-custom-danger" onClick={() => setConfirmDelete(true)}><Trash2 size={16}/> Delete kit</button>}</div>}
          </fieldset>
        </form>
      </Surface>
    </div>}
  </div>;
}
export function CustomKitPage() {
  const location = useLocation();
  const {user} = useAuth();
  // Remount on navigation or account change to avoid displaying a previous user's private kit.
  const isEditing = new URLSearchParams(location.search).has('edit');
  return <Studio key={location.pathname + location.search + (isEditing ? (user?.id || 'guest') : '')} location={location}/>;
}

export function KitLibraryPage({ mine = false }) {
  const [page, setPage] = useState(1), [data, setData] = useState(null), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setData(null); setError('');
    (mine ? kitService.mine : kitService.publicList)(page, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load kits. Try again.'); });
    return () => controller.abort();
  }, [mine, page, retry]);
  return <div className="ss-kit ss-custom-kit">
    <KitHeader title={mine ? 'My kits' : 'Explore kits'}/>
    {!mine && <section><h2 className="ss-custom-section-title">Start with a template</h2><div className="ss-template-grid">{kitTemplates.map((template,i) => {
      const Icon = templateIcons[i];
      return <Surface className="ss-template-card" key={template.id}><Icon size={26}/><h3>{template.name}</h3><p>{template.description}</p><ul>{template.types.map(([label]) => <li key={label}>{label}</li>)}</ul>
        <Link className="ss-button ss-button--secondary ss-button--md" to={'/kit/studio?template=' + template.id}>Use template <ArrowRight size={16}/></Link></Surface>;
    })}</div></section>}
    <div className="ss-custom-title-row ss-custom-list-title"><h2>{mine ? 'Saved kits' : 'Community kits'}</h2><Link className="ss-kit-link" to="/kit/studio"><Plus size={16}/> Create kit</Link></div>
    {error ? <Surface className="ss-custom-empty"><ErrorNotice message={error}/><Button onClick={() => setRetry(n => n+1)}>Retry</Button></Surface>
      : !data ? <p className="ss-custom-empty" role="status">Loading kits…</p>
      : !data.kits.length ? <Surface className="ss-custom-empty"><Bookmark size={25}/><p>{mine ? 'You have no saved kits on this page.' : 'No published kits on this page yet.'}</p><Link className="ss-kit-link" to="/kit/studio">Build a kit</Link></Surface>
      : <div className="ss-template-grid">{data.kits.map(kit => <Surface className="ss-template-card" key={kit.id}>
        <div className="ss-custom-card-top"><Layers size={24}/>{mine && <small>{kit.isPublic ? 'Public' : 'Private'}</small>}</div><h3>{kit.name}</h3><p>{kit.description || 'Custom shopping kit'}</p><small>{kit.items.length} items · Budget {money(kit.budgetPaise)}</small>
        <ul>{kit.items.slice(0,3).map(item => <li key={item.productId}>{item.name}</li>)}{kit.items.length > 3 && <li>+{kit.items.length-3} more</li>}</ul>
        <Link className="ss-button ss-button--secondary ss-button--md" to={mine ? editPath(kit.id) : sharedPath(kit.id)}>{mine ? 'Edit kit' : 'View kit'} <ArrowRight size={16}/></Link>
      </Surface>)}</div>}
    <div className="ss-custom-pagination"><Button variant="secondary" disabled={page===1 || !data} onClick={() => setPage(p => p-1)}>Previous</Button><span>Page {page}</span><Button variant="secondary" disabled={!data?.hasMore} onClick={() => setPage(p => p+1)}>Next</Button></div>
  </div>;
}
export function SharedKitPage() {
  const { id } = useParams();
  const catalogue = useCatalogue(), [kit, setKit] = useState(null), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setKit(null); setError('');
    kitService.shared(id, controller.signal).then(result => { if (!controller.signal.aborted) setKit(result.kit); })
      .catch(e => { if (!controller.signal.aborted) setError(e.status === 404 || e.status === 400 ? 'This shared kit is no longer available.' : 'Could not load this kit. Try again.'); });
    return () => controller.abort();
  }, [id, retry]);
  const quote = kitQuote(kit?.items || [], catalogue.catalog || []);
  return <div className="ss-kit ss-custom-kit"><KitHeader title={kit?.name || 'Shared kit'}/>
    {error ? <Surface className="ss-custom-empty"><ErrorNotice message={error}/><Button onClick={() => setRetry(n=>n+1)}>Retry</Button><Link to="/kit/community" className="ss-kit-link">Explore kits</Link></Surface>
    : !kit ? <p className="ss-custom-empty" role="status">Loading shared kit…</p>
    : <Surface className="ss-custom-panel ss-custom-shared"><p>{kit.description}</p><Quote quote={quote} amount={String(kit.budgetPaise/100)} {...catalogue}/>
      <div className="ss-custom-title-row"><span>{catalogue.catalog ? 'Current catalogue · excludes delivery' : 'Checking catalogue'}</span><button type="button" className="ss-kit-link" disabled={catalogue.loading} onClick={catalogue.refresh}><RefreshCw size={15}/> Refresh prices</button></div>
      <ErrorNotice message={catalogue.error}/>{catalogue.catalog && <KitItems quote={quote}/>}
      <div className="ss-custom-actions"><Link className="ss-button ss-button--primary ss-button--md" to={'/kit/studio?from=' + id}><Copy size={17}/> Customize a copy</Link><Link className="ss-kit-link" to="/kit/community">Explore more kits</Link></div>
      <ShareLink id={id}/></Surface>}
  </div>;
}
