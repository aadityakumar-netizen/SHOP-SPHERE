const titles = {
  '/flash-sales': 'Flash sales',
  '/admin/flash-sales': 'Manage flash sales',
  '/kit': 'Smart Kit Builder',
  '/kit/studio': 'Custom kit',
  '/kit/community': 'Explore kits',
  '/kit/mine': 'My kits',
  '/products': 'Browse products',
  '/wishlist': 'My wishlist',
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
    : /^\/kit\/shared\/[^/]+$/.test(path) ? 'Shared kit'
    : /^\/products\/[^/]+$/.test(path) ? 'Product details'
    : /^\/orders\/[^/]+$/.test(path) ? 'Order details' : 'Page not found';
  return label + ' | ShopSphere';
}
