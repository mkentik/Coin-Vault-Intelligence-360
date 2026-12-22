// Draws the app icons and favicon from the site logo. Run after the logo changes: node scripts/icons.mjs
// Needs Playwright with Chromium. The results are committed, so the build does not need it.
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)('playwright');

const root=new URL('../public/',import.meta.url),logo=readFileSync(new URL('assets/home/logo.svg',root),'utf8');
const uri='data:image/svg+xml;base64,'+Buffer.from(logo).toString('base64');
mkdirSync(new URL('assets/icons/',root),{recursive:true});
const browser=await chromium.launch(),page=await browser.newPage();
async function draw(size,share,background='#4d1a2c'){
  await page.setViewportSize({width:size,height:size});
  await page.setContent(`<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${background}"><img src="${uri}" width="${Math.round(size*share)}" height="${Math.round(size*share)}">`);
  return page.screenshot({omitBackground:true});
}
const save=(name,data)=>writeFileSync(new URL(name,root),data);
for(const size of [192,512]){
  save(`assets/icons/cv-${size}.png`,await draw(size,0.86));
  save(`assets/icons/cv-maskable-${size}.png`,await draw(size,0.70)); // Android crops to the middle 80%
}
save('assets/icons/apple-touch-icon.png',await draw(180,0.82)); // iOS rounds the corners itself
// favicon.ico: one 48px PNG inside the ICO container, transparent around the coin
const png=await draw(48,1,'transparent'),head=Buffer.alloc(22);
head.writeUInt16LE(1,2);head.writeUInt16LE(1,4);head.writeUInt8(48,6);head.writeUInt8(48,7);
head.writeUInt16LE(1,10);head.writeUInt16LE(32,12);head.writeUInt32LE(png.length,14);head.writeUInt32LE(22,18);
save('favicon.ico',Buffer.concat([head,png]));
await browser.close();
