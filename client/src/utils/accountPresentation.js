// Only accept in-app return paths from protected routes, never external redirects.
export function accountReturnPath(from) {
  const path = from?.pathname;
  if (typeof path !== 'string' || (path !== '/' && !/^\/(?:profile|wishlist|products(?:\/[a-z0-9_-]+)?|flash-sales|checkout|orders(?:\/[a-f0-9]{24})?|admin|kit\/(?:studio|mine))\/?$/i.test(path))) return '/profile';
  const search = typeof from.search === 'string' && from.search.startsWith('?') ? from.search : '';
  const hash = typeof from.hash === 'string' && from.hash.startsWith('#') ? from.hash : '';
  return path + search + hash;
}

export function validateAccountForm({ name, email, password, confirmPassword }, registering = false) {
  const errors = {};
  if (registering && (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 60)) {
    errors.name = 'Enter a name between 2 and 60 characters.';
  }
  if (typeof email !== 'string' || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Enter a valid email address.';
  if (typeof password !== 'string' || !password.length) errors.password = 'Enter your password.';
  else if (registering && password.length < 6) errors.password = 'Use at least 6 characters.';
  else if (new TextEncoder().encode(password).length > (registering ? 72 : 1024)) errors.password = registering ? 'Use at most 72 UTF-8 bytes.' : 'Password is too long.';
  if (registering && confirmPassword !== password) errors.confirmPassword = 'Passwords do not match.';
  return errors;
}

export function accountErrorMessage(error, registering = false) {
  const status = error?.status;
  if (status === 401 && !registering) return 'Invalid email address or password.';
  if (status === 403 && !registering) return 'This account could not sign in. Check your account or try again later.';
  if (status === 409 && registering) return 'An account with this email already exists. Sign in instead.';
  if (status === 429) return 'Too many attempts. Wait a moment and try again.';
  if (status === 400) return 'Check your account details and try again.';
  if (!status || status >= 500) return 'We couldn’t connect to ShopSphere. Please try again.';
  return registering ? 'Account creation could not be confirmed. Please try again or sign in if you already registered.' : 'Sign-in could not be confirmed. Please try again.';
}

export function memberSince(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(date) : 'Not available';
}

export function accountInitials(name) {
  return String(name || '').trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(word => Array.from(word)[0]?.toLocaleUpperCase()).join('') || 'S';
}
