// Run after a local-only build: COINVAULT_CONFIG=<empty/nonexistent file path> python3 scripts/build.py
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('../../public/',import.meta.url))); // without a final slash, so that '/' is served too
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'};
test('CSV import preview, append, repeated import, export, offline and free page',{timeout:90000},async()=>{
 const server=createServer(async(req,res)=>{try{let f=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(root))throw Error();if((await stat(f)).isDirectory())f=join(f,'index.html');res.setHeader('content-type',types[extname(f)]??'application/octet-stream');res.end(await readFile(f));}catch{res.statusCode=404;res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 let browser;
 try{browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:820,height:1180},acceptDownloads:true});const page=await context.newPage();const errors=[];const outside=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(!r.url().startsWith(base)&&!r.url().startsWith('blob:'))outside.push(r.url());});
 await page.goto(base+'/app/');assert.equal(await page.locator('#csv-import input[type=file]').isVisible(),false,'closed until asked for, so the collection stays near the top');await page.locator('#csv-box summary').click();await page.locator('#csv-import input[type=file]').waitFor();await page.locator('input[name=name]').fill('Existing coin');await page.locator('#item-form button[type=submit]').click();assert.equal(await page.locator('#count').textContent(),'1');
 const csv={name:'numista.csv',mimeType:'text/csv',buffer:Buffer.from('Title,Year,Quantity,Purchase Price,Value,N#\nSovereign,1937,2,100,125,12345')};
 const box=page.locator('#csv-import');async function select(){await box.locator('input[type=file]').setInputFiles(csv);await box.locator('select').nth(1).selectOption('unit');await box.getByRole('button',{name:'Προεπισκόπηση εισαγωγής'}).click();}
 await select();await box.getByText('2 νέες εγγραφές · 0 πιθανές ομοιότητες · 0 γραμμές με πρόβλημα.').waitFor();assert.equal(await page.locator('#count').textContent(),'1');page.once('dialog',d=>d.accept());await box.getByRole('button',{name:'Προσθήκη νέων αντικειμένων'}).click();assert.equal(await page.locator('#count').textContent(),'3');
 await select();await box.getByText('0 νέες εγγραφές · 1 πιθανές ομοιότητες · 0 γραμμές με πρόβλημα.').waitFor();assert.equal(await box.getByRole('button',{name:'Προσθήκη νέων αντικειμένων'}).isDisabled(),true);
 const downloaded=page.waitForEvent('download');await box.getByRole('button',{name:'Εξαγωγή CSV'}).click();assert.equal((await downloaded).suggestedFilename(),'collectvista-collection.csv');
 await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await context.setOffline(true);await page.reload();await page.locator('#csv-box summary').click();await box.locator('input[type=file]').waitFor();assert.equal(await page.locator('#count').textContent(),'3');
 await context.setOffline(false);await page.reload();await page.locator('#csv-box summary').click();
 await box.locator('input[type=file]').setInputFiles({name:'sales.csv',mimeType:'text/csv',buffer:Buffer.from('Title;Quantity;Cost;Purchase date;Tags;Sale price;Sale date\nΔραχμή;3;30;6/5/2024;ασήμι;45;7/5/2024')});await box.locator('select').nth(1).selectOption('total');await box.getByLabel('Όταν η ποσότητα είναι πάνω από 1').selectOption('one');await box.getByRole('button',{name:'Προεπισκόπηση εισαγωγής'}).click();await box.getByText('1 νέες εγγραφές · 0 πιθανές ομοιότητες · 0 γραμμές με πρόβλημα.').waitFor();page.once('dialog',d=>d.accept());await box.getByRole('button',{name:'Προσθήκη νέων αντικειμένων'}).click();await page.locator('#filter-state').selectOption('sold');assert.match((await page.locator('#items article').innerText()).replace(/\s/g,' '),/Δραχμή.*30,00.*45,00.*\+15,00.*Ποσότητα: 3.*6\/5\/2024/);
 await page.getByRole('button',{name:'English'}).click();await box.locator('input[type=file]').setInputFiles({name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from('Title,Purchase Price,Year,Other\nA,"1,000",1900,x\nCrown,5,1890,y')});await box.getByText('2 CSV rows.',{exact:true}).waitFor();await box.locator('select').nth(1).selectOption('unit');await box.getByRole('button',{name:'Preview import'}).click();
 await box.getByText(/^Row 2: .*thousands separator/).waitFor();assert.doesNotMatch(await box.innerText(),/[α-ωά-ώ]{3,}/i);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await box.locator('input[type=file]').setInputFiles({name:'greek.csv',mimeType:'text/csv',buffer:Buffer.from([84,44,65,10,0xcb,0xdf,44,49])});await box.getByText('The file is not UTF-8. Save it as CSV UTF-8.').waitFor();
 await page.getByRole('button',{name:'Ελληνικά'}).click();await page.goto(base+'/pricing/');assert.match(await page.locator('main').innerText(),/Δεν πωλούνται συνδρομές/);assert.doesNotMatch(await page.locator('main').innerText(),/€2,99/);assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
});
