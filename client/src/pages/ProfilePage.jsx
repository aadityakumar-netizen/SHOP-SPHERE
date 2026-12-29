import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Calendar, ChevronRight, LogOut, Mail, Package, RefreshCw, ShieldCheck, ShoppingBag, SlidersHorizontal, UserRound, Trash2, Layers, Heart } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRecommendations } from '../context/RecommendationContext';
import { Badge, Button, Surface } from '../design/primitives';
import { AccountNotice } from '../components/AccountUI';
import { accountInitials, memberSince } from '../utils/accountPresentation';
import { isPreview } from '../utils/previewMode';

function AccountShortcut({ icon:Icon, title, detail, path }) {
  return <Link to={path} className="ss-account-shortcut"><span className="ss-account-icon"><Icon size={21}/></span><span><strong>{title}</strong><small>{detail}</small></span><ArrowRight size={17} className="ss-account-shortcut-arrow"/></Link>;
}

function ProfileContent({user,isAdmin,logout}) {
  const navigate = useNavigate();
  const { personalizationEnabled, prefsLoading, prefsError, refreshPreferences, setPersonalizationEnabled, clearHistory } = useRecommendations();
  const [busy,setBusy] = useState(null);
  const [notice,setNotice] = useState(null);
  const [confirm,setConfirm] = useState(false);
  const lock = useRef(false);
  const confirmRef = useRef(null);
  const disabled = Boolean(busy);
  async function changePreference() {
    if (lock.current || prefsLoading || prefsError) return;
    lock.current = true;
    setBusy('toggle'); setNotice(null);
    try {
      const result = await setPersonalizationEnabled(!personalizationEnabled);
      setNotice({tone:'success', text:result.preferences.personalizationEnabled ? 'Personalized recommendations enabled.' : 'Personalized recommendations paused.'});
    } catch {
      setNotice({tone:'error',text:'Could not confirm the preference change. Reload the saved preference before trying again.'});
    } finally { lock.current = false; setBusy(null); }
  }
  async function clear() {
    if (lock.current || !confirm) return;
    lock.current = true;
    setConfirm(false); setBusy('clear'); setNotice(null);
    try {
      await clearHistory();
      setNotice({tone:'success',text:'Recommendation history cleared. Your order history is unchanged.'});
    } catch {
      setNotice({tone:'error',text:'Could not confirm that history was cleared. You can try again.'});
    } finally { lock.current = false; setBusy(null); }
  }

  return <div className="ss-account-page">
    <nav aria-label="Breadcrumb" className="ss-purchase-crumbs"><Link to="/">Home</Link><ChevronRight size={15}/><span aria-current="page">Your account</span></nav>
    <header className="ss-account-header"><div><h1>Your account</h1><p>Manage your profile, purchases and recommendations.</p></div><Button variant="secondary" onClick={()=>{logout();navigate('/',{replace:true});}} disabled={disabled}><LogOut size={17}/> Sign out</Button></header>
    {isPreview && <AccountNotice tone="info">Preview account · your live ShopSphere data is separate.</AccountNotice>}
    <div className="ss-account-layout">
      <div className="ss-account-aside">
        <Surface as="section" className="ss-account-identity" aria-label="Account overview">
          <div className="ss-account-avatar" aria-hidden="true">{accountInitials(user.name)}</div>
          <h2>{user.name}</h2><p>{user.email}</p><Badge tone={isAdmin?'brand':'neutral'}><ShieldCheck size={14}/> {isAdmin?'Administrator':'Customer account'}</Badge>
          <div className="ss-account-member"><Calendar size={17}/> <span>Member since <strong>{memberSince(user.createdAt)}</strong></span></div>
        </Surface>
        <Surface as="nav" className="ss-account-links" aria-label="Account shortcuts">
          <AccountShortcut icon={Package} title="Your orders" detail="Track and review purchases" path="/orders"/>
          <AccountShortcut icon={ShoppingBag} title="Browse products" detail="Discover your next upgrade" path="/products"/>
          <AccountShortcut icon={Heart} title="Your wishlist" detail="Products saved for later" path="/wishlist"/>
          <AccountShortcut icon={Layers} title="Kit Builder" detail="Build a setup within budget" path="/kit"/>
          {isAdmin && <AccountShortcut icon={ShieldCheck} title="Admin dashboard" detail="Manage products and orders" path="/admin"/>}
        </Surface>
      </div>
      <div className="ss-account-main">
        <Surface as="section" className="ss-account-section" aria-labelledby="personal-info-title">
          <div className="ss-account-section-heading"><span className="ss-account-icon"><UserRound size={22}/></span><div><h2 id="personal-info-title">Personal information</h2><p>Details associated with your account.</p></div></div>
          <dl className="ss-account-fields">
            <div><dt><UserRound size={16}/> Full name</dt><dd>{user.name}</dd></div>
            <div><dt><Mail size={16}/> Email address</dt><dd>{user.email}</dd></div>
            <div><dt><ShieldCheck size={16}/> Account type</dt><dd>{isAdmin?'Administrator':'Customer account'}</dd></div>
            <div><dt><Calendar size={16}/> Member since</dt><dd>{memberSince(user.createdAt)}</dd></div>
          </dl>
        </Surface>
        <Surface as="section" className="ss-account-section" aria-labelledby="privacy-title">
          <div className="ss-account-section-heading"><span className="ss-account-icon"><SlidersHorizontal size={22}/></span><div><h2 id="privacy-title">Personalization &amp; Privacy</h2><p>Choose how your activity is used to recommend products.</p></div></div>
          <div className="ss-account-setting">
            <div><h3>Personalized recommendations</h3><p>{prefsLoading?'Loading your saved preference…':prefsError?'Your saved preference could not be loaded.':personalizationEnabled?'Uses your views, searches, cart activity and eligible orders.':'Popular picks are shown instead of personalized recommendations.'}</p></div>
            {prefsError ? <Button variant="secondary" onClick={refreshPreferences} disabled={disabled}><RefreshCw size={16}/> Reload preference</Button> :
            prefsLoading ? <span role="status" className="ss-account-prefs-loading"><RefreshCw size={17} className="animate-spin"/> Loading…</span> :
            <button type="button" role="switch" aria-label="Personalized recommendations" aria-checked={personalizationEnabled} className="ss-account-switch" disabled={disabled} onClick={changePreference}><span>{busy==='toggle'?'Saving…':personalizationEnabled?'Enabled':'Paused'}</span><span className={'ss-account-switch-track'+(personalizationEnabled?' is-on':'')} aria-hidden="true"><i/></span></button>}
          </div>
          <div className="ss-account-setting">
            <div><h3>Recommendation history</h3><p>Delete tracked interactions and exclude earlier orders from future recommendations. Your saved orders stay intact.</p></div>
            <Button variant="secondary" className="ss-account-clear" disabled={disabled || confirm} onClick={()=>{setConfirm(true);setNotice(null);requestAnimationFrame(()=>confirmRef.current?.focus());}}><Trash2 size={16}/> {busy==='clear'?'Clearing…':'Clear history'}</Button>
          </div>
          {confirm && <div className="ss-account-confirm" ref={confirmRef} tabIndex={-1} role="group" aria-label="Confirm clearing recommendation history">
            <strong>Clear your recommendation history?</strong><p>This cannot restore your previous interactions. Your orders and receipts will not be deleted.</p>
            <div><Button variant="secondary" onClick={()=>{setConfirm(false);requestAnimationFrame(()=>document.querySelector('.ss-account-clear')?.focus());}}>Keep history</Button><button type="button" className="ss-button ss-account-danger" onClick={clear}>Clear history now</button></div>
          </div>}
          {notice && <AccountNotice tone={notice.tone}>{notice.text}</AccountNotice>}
          <p className="ss-account-privacy-note"><ShieldCheck size={17}/> Guest browsing activity is not merged into your account when you sign in.</p>
        </Surface>
      </div>
    </div>
  </div>;
}

export default function ProfilePage() {
  const { user, isAdmin, logout } = useAuth();
  if (!user) return null;
  return <ProfileContent key={user.id || user._id} user={user} isAdmin={isAdmin} logout={logout}/>;
}
