import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const tokens = read('../src/design/tokens.css');
function channel(name) {
  const value = tokens.match(new RegExp(`--ss-${name}: ([\\d ]+);`));
  assert.ok(value, name);
  return value[1].split(' ').map(Number);
}
function luminance(rgb) {
  return rgb.map(n => {
    const x = n / 255;
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  }).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0);
}
function contrast(a,b) {
  const [hi,lo] = [luminance(channel(a)),luminance(channel(b))].sort((x,y)=>y-x);
  return (hi+.05)/(lo+.05);
}
test('primary brand action and text pairings meet normal-text AA contrast', () => {
  for (const [a,b] of [['white','brand-700'],['white','brand-800'],['brand-300','navy'],['muted','cloud'],['brand-800','brand-100'],['warning','white'],['danger','white']]) {
    assert.ok(contrast(a,b)>=4.5, `${a} on ${b}: ${contrast(a,b)}`);
  }
});
test('store branding has no invented domain suffix and uses the new favicon', () => {
  const paths = ['../index.html','../src/components/Navbar.jsx','../src/components/Footer.jsx','../src/components/AccountUI.jsx','../src/pages/LoginPage.jsx','../src/pages/RegisterPage.jsx'];
  for (const p of paths) assert.doesNotMatch(read(p), /ShopSphere\.in|>\.in<\/span>/i);
  assert.match(read('../index.html'),/shopsphere-mark\.svg/);
  for (const p of paths.slice(1,4)) assert.match(read(p), /<BrandLogo/);
  for (const p of paths.slice(4)) assert.match(read(p), /<AuthPageFrame/);
});
test('design preview is isolated from application providers and uses no API services', () => {
  const entry = read('../src/main.jsx');
  assert.match(entry, /import\.meta\.env\.DEV \|\| isPreview/);
  assert.match(entry, /showDesignSystem \? <Suspense[^>]*fallback=.*<DesignSystemPage \/><\/Suspense> : <App \/>/);
  assert.doesNotMatch(read('../src/design/DesignSystemPage.jsx'), /from ['"].*(context|services)|fetch\(|axios\./);
  assert.match(read('../vite.config.js'), /feat\/ui-ux-redesign/);
});
