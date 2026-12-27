const titles = {
  '/flash-sales': 'Flash sales',
  '/admin/flash-sales': 'Manage flash sales',
  '/kit': 'Smart Kit Builder',
  '/products': 'Browse products',
  '/cart': 'Shopping cart',
  '/checkout': 'Checkout',
  '/orders': 'Order history',
  '/admin': 'Admin dashboard',
  '/login': 'Sign in',
  '/register': 'Create account',
  '/profile': 'Account and privacy',
};
export function routeTitle(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return 'ShopSphere — Discover smarter. Shop better.';
  const label = Object.hasOwn(titles, path) ? titles[path]
    : /^\/products\/[^/]+$/.test(path) ? 'Product details'
    : /^\/orders\/[^/]+$/.test(path) ? 'Order details' : 'Page not found';
  return label + ' | ShopSphere';
}
