// Vercel's build environment plus the feature branches' explicit build
// marker make preview routing independent of the configured API destination.
export const isPreview = import.meta.env.VITE_VERCEL_ENV === 'preview' ||
  import.meta.env.VITE_SHOPSPHERE_ISOLATED_PREVIEW === true;
