import {test} from 'node:test';import assert from 'node:assert/strict';
import {readCSV,autoMap,prepareImport,exportCSV,targetsFor,targetLabel,duplicates} from '../public/assets/import-csv.mjs';
const cat='Νομίσματα';let seq=0;const run=(csv,opts={})=>{const p=readCSV(csv);return prepareImport(p,{mapping:autoMap(p.headers,cat),defaultCategory:cat,makeId:()=>`id-${++seq}`,...opts});};
test('BOM, semicolon, quoted multiline, exact cents and quantity',()=>{const r=run('\ufeffTitle;Country;Year;Quantity;Purchase Price;Value;Notes\r\n"Sovereign; proof";UK;1937;3;10,00;11,00;"a\nb"',{amountMode:'total'});assert.equal(r.items.length,3);assert.equal(r.items.reduce((t,x)=>t+Math.round(x.cost*100),0),1000);assert.equal(r.items[0].details.year,1937);assert.match(r.items[0].notes,/a\nb/);});
test('duplicates only flagged, never merge N# variants',()=>{let r=run('Title,Year,N#,Quantity\nSovereign,1937,1,1\nSovereign,1938,1,1');assert.equal(r.items.length,2);r=run('Title,Year,N#,Quantity\nSovereign,1937,1,1\nSovereign,1937,1,1');assert.equal(r.items.length,1);assert.equal(r.similar.length,1);assert.equal(run('Title,Year\nSovereign,1937',{existing:r.items}).items.length,0);});
test('foreign currency invalid quantities malformed row and no invented values',()=>{const r=run('Title,Currency,Quantity,Cost\nA,USD,1,5\nB,EUR,0,9\nC,EUR,1\nD,EUR,1,');assert.equal(r.issues.length,3);assert.equal(r.items.length,1);assert.equal(r.missing,1);assert.equal(r.items[0].notes,'');const z=run('Title,Cost,Value,True_zero\nA,0,0,\nB,0,5,cost\nC,7,5,cost').items;assert.deepEqual(z.map(x=>x.details),[{},{true_zero:'cost'},{}],'a zero is right only when the file says so');assert.deepEqual(run(exportCSV(z)).items.map(x=>x.details),z.map(x=>x.details));});
test('limits and input validation',()=>{assert.throws(()=>readCSV('Title,Notes\n"bad,x'));assert.throws(()=>readCSV('X'.repeat(2*1024*1024+1)));assert.equal(run('Title,Quantity\nA,1001').issues.length,1);assert.equal(run('Title,Year\nA,99999').issues.length,1);});
test('safe spreadsheet export; JSON remains authoritative',()=>{const r=run('Title,Notes\n"=cmd",hello');assert.match(exportCSV(r.items),/"\x27=cmd"/);assert.match(exportCSV(r.items),/hello/);});
test('column mapping handles repeated headings without dropping unmapped content',()=>{const r=run('Title,Grade,Grade,Other\nCoin,UNC,MS65,x');assert.equal(r.items[0].details.grade,'UNC');assert.match(r.items[0].notes,/Grade: MS65/);});

test('a number that could be thousands or decimals is never guessed',()=>{const r=run('Title;Purchase Price;Value;Quantity\nA;1,000;;\nB;1.500;;\nC;;2,345;\nD;1;1;1,000\nE;1234,50;1.5;2');assert.deepEqual(r.issues.map(i=>i.row),[2,3,4,5]);assert.deepEqual(r.items.map(i=>[i.name,i.cost,i.value]),[['E',1234.5,1.5],['E',1234.5,1.5]]);
 const d=run('Title,Weight,Year\nA,"7,988",1937\nB,7.988,1937\nC,1,"1,937"');assert.equal(d.items[0].details.weight_g,undefined);assert.match(d.items[0].notes,/Weight.*7,988/i);assert.equal(d.items[1].details.weight_g,7.988);assert.deepEqual(d.issues.map(i=>i.row),[4]);
 assert.equal(run('Title;Weight\nA;7,988').items[0].details.weight_g,7.988,'a file with semicolons uses decimal commas');});
test('every message exists in Greek and in English',()=>{const greek=/[α-ωά-ώ]/i,both=e=>{assert.match(e.message,greek);assert.ok(e.en&&!greek.test(e.en),e.en);return true;};
 for(const bad of ['x','Title,Notes\n"bad,x','A,B\n','X'.repeat(2*1024*1024+1),'A,B\n'+'1,2\n'.repeat(10001)])assert.throws(()=>readCSV(bad),both);
 const p=readCSV('Title,Cost\nA,1');for(const o of [{mapping:['','']},{mapping:['name','cost'],defaultCategory:'x'},{mapping:['name','cost'],amountMode:'?'}])assert.throws(()=>prepareImport(p,{defaultCategory:cat,...o}),both);
 const r=run('Title,Category,Currency,Quantity,Cost,Year\nA,Unknown,,,,\nB,,USD,,,\nC,,,0,,\nD,,,,-1,\nE,,,,x,\nF,,,,,99999\nG,\n,,,,,');assert.equal(r.issues.length,7);for(const i of r.issues){assert.match(i.el,greek);assert.ok(!greek.test(i.en),i.en);}});
test('every import target has a Greek and an English label',()=>{for(const t of targetsFor(cat)){const [el,en]=targetLabel(t,cat);assert.ok(el&&en&&en!==t,t);}});
test('purchase, sale and tags are read; dates are day first and never guessed',()=>{
 const r=run('Title;Purchase date;Acquisition place;Buy costs;Tags;Sale price;Sale date;Sell costs\nA;6/5/2024;Αθήνα;4,50;ασήμι, δώρο;;;\nB;2024-05-06;;;;20;7.5.2024;1\nC;31/2/2024;;;;;;\nD;2024-05-06;;;;20;2024-05-05;\nE;;;1.500;;;;');
 assert.deepEqual(r.items[0].details,{bought_on:'2024-05-06',bought_from:'Αθήνα',buy_costs:4.5,tags:'ασήμι, δώρο'});
 assert.deepEqual(r.items[1].details,{status:'sold',bought_on:'2024-05-06',sold_price:20,sold_on:'2024-05-07',sell_costs:1});
 assert.deepEqual(r.issues.map(i=>i.row),[4,5,6]);
 const us=run('Title,Purchase date\nA,05/06/2024\nB,05/26/2024\nC,2024-05-06');assert.deepEqual(us.issues.map(i=>i.row),[2,3],'one month-first date makes the whole column unsafe');assert.equal(us.items.length,1);});
test('a quantity becomes separate records or one record; amounts stay exact',()=>{
 const csv='Title,Quantity,Cost,Value,Buy costs\nA,3,10,20,1',f=o=>run(csv,o).items.map(x=>[x.cost,x.value,x.details.buy_costs,x.details.quantity]);
 assert.deepEqual(f({amountMode:'total'}),[[3.34,6.67,0.34,undefined],[3.33,6.67,0.33,undefined],[3.33,6.66,0.33,undefined]]);
 assert.deepEqual(f({amountMode:'unit',quantityMode:'one'}),[[30,60,3,3]]);assert.deepEqual(f({amountMode:'total',quantityMode:'one'}),[[10,20,1,3]]);
 assert.equal(run('Title,Quantity\nA,5000',{quantityMode:'one'}).items[0].details.quantity,5000);assert.throws(()=>run(csv,{quantityMode:'?'}));});
test('a sold or wished record with every new field survives export and import',()=>{
 const src=run('Title;Status;Quantity;Cost;Value;Purchase date;Acquisition place;Buy costs;Tags;Sale price;Sale date;Sell costs\nA;sold;3;100;5;2024-05-06;X;4;a, b;20;2024-05-07;1\nB;Επιθυμία, δεν το έχω ακόμα;1;0;7;;;;;;;',{amountMode:'total',quantityMode:'one'}).items;assert.deepEqual(src.map(x=>x.details.status),['sold','wish']);
 const back=run(exportCSV(src),{amountMode:'total',quantityMode:'one'});assert.deepEqual(back.issues,[]);assert.deepEqual(back.items.map(({name,cost,value,details})=>({name,cost,value,details})),src.map(({name,cost,value,details})=>({name,cost,value,details})));});
test('possible duplicates are owned records that look the same; a sold part is not one',()=>{
 const m=(id,name,d={})=>({id,name,category:cat,details:d});assert.deepEqual(duplicates([m('1','Λίρα',{year:1911}),m('2','Άλλο'),m('3','λιρα ',{year:1911}),m('4','Λίρα',{year:1912}),m('5','Λίρα',{year:1911,status:'sold'}),m('6','Λίρα',{year:1911,serial:'x'})]).map(x=>x.id),['1','3']);});

test('a purchase in another currency: the euros are computed only from the amount and the rate of the file',()=>{
 const h='Title;Quantity;Cost;Original currency;Original amount;Exchange rate\n',r=run(h+'A;1;;USD;200;1,09\nB;1;50;GBP;40;0,8\nC;1;;USD;200;\nD;1;5;;200;1\nE;1;5;XXX;200;1');
 assert.deepEqual(r.items.map(x=>[x.name,x.cost,x.details]),[['A',183.49,{buy_currency:'USD',buy_amount:200,buy_rate:1.09}],['B',50,{buy_currency:'GBP',buy_amount:40,buy_rate:0.8}]]);
 assert.deepEqual(r.issues.map(i=>i.row),[4,5,6]);
 const q=run(h+'A;3;;USD;100;1',{amountMode:'total'}).items;assert.deepEqual(q.map(x=>[x.cost,x.details.buy_amount]),[[33.34,33.34],[33.33,33.33],[33.33,33.33]]);
 assert.deepEqual(run(h+'A;3;;USD;100;2',{amountMode:'unit',quantityMode:'one'}).items.map(x=>[x.cost,x.details.buy_amount]),[[150,300]]);
 assert.equal(run('Title,Currency,Cost\nA,USD,5').issues.length,1,'an amount in another currency is never taken as euros');});
test('provenance columns are read, a text that does not fit stays in the notes, and all of it is exported',()=>{
 const src=run('Title,Provenance,Auction house,Lot,Auction date,Receipts\nA,"Συλλογή Α\nΒ",Οίκος,12,20/11/1998,Τιμολόγιο\nB,'+'x'.repeat(600)+',,,,');
 assert.deepEqual(src.issues,[]);assert.deepEqual(src.items[0].details,{prev_owners:'Συλλογή Α\nΒ',auction:'Οίκος',lot:'12',auction_on:'1998-11-20',documents:'Τιμολόγιο'});
 assert.equal(src.items[1].details.prev_owners,undefined);assert.match(src.items[1].notes,/x{600}/);assert.deepEqual(run(exportCSV(src.items)).items[0].details,src.items[0].details);});
