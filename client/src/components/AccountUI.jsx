import '../design/account.css';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, Layers, Package, ShieldCheck, Loader2, CheckCircle2 } from 'lucide-react';
import { BrandLogo, Button } from '../design/primitives';
import { isPreview } from '../utils/previewMode';
import { accountErrorMessage, validateAccountForm } from '../utils/accountPresentation';

export function AccountNotice({ tone = 'error', children, role = tone === 'error' ? 'alert' : 'status' }) {
  const Icon = tone === 'error' ? AlertCircle : tone === 'success' ? CheckCircle2 : ShieldCheck;
  return <div className={'ss-account-notice ss-account-notice--' + tone} role={role}><Icon size={19} aria-hidden="true"/><div>{children}</div></div>;
}

export function AuthPageFrame({ registering, children, alternate }) {
  return <div className="ss-auth-page">
    <Link to="/" className="ss-auth-back"><ArrowLeft size={16}/> Back to shopping</Link>
    <div className="ss-auth-layout">
      <aside className="ss-auth-story">
        <BrandLogo tone="dark" size="md"/>
        <div className="ss-auth-story-image"><img src="/images/home-headphones.jpg" alt="Black over-ear headphones on a warm yellow surface" width="1000" height="650"/></div>
        <div className="ss-auth-story-content">
          <h2>Make tech shopping yours.</h2>
          <ul><li><Package size={22}/> Follow your orders in one place</li><li><Layers size={22}/> Build kits for your budget</li><li><ShieldCheck size={22}/> Manage your recommendation preferences</li></ul>
        </div>
      </aside>
      <section className="ss-auth-card" aria-labelledby="auth-title">
        <header className="ss-auth-heading"><div className="ss-auth-mobile-brand"><BrandLogo size="md"/></div><h1 id="auth-title">{registering ? 'Create account' : 'Sign in'}</h1><p>{registering ? 'Set up your ShopSphere account.' : 'Welcome back to ShopSphere.'}</p></header>
        {isPreview && <AccountNotice tone="info">You’re in an isolated preview. Use a test account, not your live ShopSphere credentials.</AccountNotice>}
        {children}
        <div className="ss-auth-alternate">{alternate}</div>
      </section>
    </div>
  </div>;
}

function AuthField({ id, label, error, hint, passwordField, ...input }) {
  const [visible, setVisible] = useState(false);
  const description = error || hint;
  return <div className="ss-field ss-auth-field">
    <label htmlFor={id}>{label}</label>
    <div className={passwordField ? 'ss-auth-password' : undefined}>
      <input {...input} id={id} className="ss-input" type={passwordField ? (visible ? 'text' : 'password') : input.type}
        aria-invalid={error ? 'true' : undefined} aria-describedby={description ? id + '-hint' : undefined}/>
      {passwordField && <button type="button" disabled={input.disabled} onClick={() => setVisible(v => !v)} aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()} aria-pressed={visible} className="ss-auth-password-toggle">{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</button>}
    </div>
    {description && <p id={id+'-hint'} className={error ? 'ss-field-error' : 'ss-field-hint'}>{description}</p>}
  </div>;
}

export function AccountForm({ registering = false, onSubmit, onSuccess }) {
  const [values, setValues] = useState({ name:'', email:'', password:'', confirmPassword:'' });
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef(null);
  const formRef = useRef(null);
  const failureRef = useRef(null);
  useEffect(() => () => { activeRequest.current?.abort(); activeRequest.current = null; }, []);
  useEffect(() => { if (failure) failureRef.current?.focus(); }, [failure]);

  const field = (name) => ({
    value: values[name], disabled: busy, name, required: true, error: errors[name],
    onChange: ({target}) => {
      setValues(old => ({ ...old, [name]: target.value }));
      setErrors(old => ({ ...old, [name]: undefined, ...(name === 'password' ? {confirmPassword: undefined} : {}) }));
      if (failure) setFailure('');
    },
  });

  async function submit(event) {
    event.preventDefault();
    if (activeRequest.current) return;
    setFailure('');
    const validation = validateAccountForm(values, registering);
    setErrors(validation);
    const first = Object.keys(validation)[0];
    if (first) {
      requestAnimationFrame(() => formRef.current?.elements.namedItem(first)?.focus());
      return;
    }
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    try {
      await onSubmit({ name:values.name.trim(), email:values.email.trim().toLowerCase(), password:values.password }, controller.signal);
      if (!controller.signal.aborted) onSuccess();
    } catch (error) {
      if (!controller.signal.aborted) setFailure(accountErrorMessage(error, registering));
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setBusy(false);
      }
    }
  }

  return <form ref={formRef} className="ss-auth-form" onSubmit={submit} noValidate aria-busy={busy}>
    {failure && <div tabIndex={-1} ref={failureRef}><AccountNotice>{failure}</AccountNotice></div>}
    {registering && <AuthField id="account-name" label="Your name" placeholder="First and last name" type="text" autoComplete="name" maxLength={60} {...field('name')}/>}
    <AuthField id="account-email" label="Email" placeholder="e.g. name@example.com" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} {...field('email')}/>
    <AuthField id="account-password" label="Password" placeholder={registering ? 'At least 6 characters' : 'Enter your password'} passwordField autoComplete={registering ? 'new-password' : 'current-password'} hint={registering ? 'Use at least 6 characters.' : undefined} {...field('password')}/>
    {registering && <AuthField id="account-confirm" label="Confirm password" placeholder="Re-enter your password" passwordField autoComplete="new-password" {...field('confirmPassword')}/>}
    <Button type="submit" disabled={busy} className="ss-auth-submit">{busy && <Loader2 size={18} className="animate-spin"/>}{busy ? (registering ? 'Creating account…' : 'Signing in…') : (registering ? 'Create your ShopSphere account' : 'Sign in')}{!busy && <ArrowRight size={17}/>}</Button>
  </form>;
}
