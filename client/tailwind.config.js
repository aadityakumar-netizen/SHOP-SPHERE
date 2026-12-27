const channels = (token) => `rgb(var(--ss-${token}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: Object.fromEntries([50,100,200,300,400,500,600,700,800,900].map(n => [n, channels(`brand-${n}`)])),
        sphere: {
          navy: channels('navy'),
          raised: channels('navy-raised'),
          cloud: channels('cloud'),
          muted: channels('muted'),
          line: channels('line'),
          offer: channels('offer'),
        },
      },
      fontFamily: {
        sans: ['var(--ss-font-body)'],
        display: ['var(--ss-font-display)'],
      },
      borderRadius: { 'sphere': 'var(--ss-radius-lg)' },
      boxShadow: { 'sphere': 'var(--ss-shadow)' },
    },
  },
  plugins: [],
};
