// Offline CSV import. No network, credentials, or AI. Model validation is authoritative.
import {item, MAX_ITEMS} from './model.mjs';
import {CATEGORIES, fieldsFor} from './categories.mjs';
export const MAX_CSV_BYTES=2*1024*1024;
// Every message has a Greek and an English text, like the messages of the model.
const fail=(el,en)=>{throw Object.assign(new Error(el),{en});};
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/[\s_]+/g,' ');
// Strict CSV with quoted fields, embedded CR/LF and escaped double quotes.
function parse(text,sep){
 const table=[];let row=[],cell='',quote=false,closed=false;
 const finish=()=>{row.push(cell);cell='';closed=false;};
 const line=()=>{finish();if(row.some(x=>x.trim()))table.push(row);row=[];if(table.length>10001)fail('Πάρα πολλές γραμμές CSV (έως 10.000).','Too many CSV rows (10,000 maximum).');};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quote){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quote=false;closed=true;}}else cell+=c;continue;}
  if(c===sep){finish();continue;}if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;line();continue;}
  if(closed)fail('Μη αναμενόμενος χαρακτήρας μετά από πεδίο σε εισαγωγικά.','Unexpected character after quoted CSV field.');
  if(c==='"'){if(cell)fail('Μη αναμενόμενα εισαγωγικά στο CSV.','Unexpected quote in CSV.');quote=true;continue;}cell+=c;
 }
 if(quote)fail('Εισαγωγικά που δεν κλείνουν στο CSV.','Unclosed quote in CSV.');if(row.length||cell||closed)line();
 if(table.length<2||table[0].length<2||table[0].length>100)fail('Το CSV πρέπει να έχει επικεφαλίδες, δύο στήλες και μία γραμμή δεδομένων.','CSV needs a header, at least two columns and one data row.');
 return table;
}
export function readCSV(raw){
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>MAX_CSV_BYTES)fail('Μέγιστο μέγεθος CSV: 2 MiB.','Maximum CSV size: 2 MiB.');
 const text=raw.replace(/^\uFEFF/,'');let candidates=[];
 for(const delimiter of [',',';','\t']){try{const [headers,...rows]=parse(text,delimiter);const consistent=rows.filter(r=>r.length===headers.length).length;candidates.push({headers,rows,delimiter,score:consistent/rows.length});}catch{/* try next separator */}}
 candidates.sort((a,b)=>b.score-a.score||b.headers.length-a.headers.length);
 if(!candidates.length)fail('Το αρχείο δεν διαβάζεται ως CSV. Χρησιμοποίησε κόμμα, ερωτηματικό ή tab, έως 10.000 γραμμές.','The file cannot be read as CSV. Use comma, semicolon or tab, with up to 10,000 rows.');
 return candidates[0];
}
const aliases={name:['title','name','coin name','nom','titre','ονομα','τιτλος','description'],category:['category','item type','type of item','categorie','κατηγορια'],cost:['cost','purchase price','price paid','acquisition price','purchase cost','prix achat','κοστος αγορας','τιμη αγορας'],value:['value','estimated value','market value','valuation','estimation','εκτιμηση','αξια'],notes:['notes','comment','comments','remarks','σημειωσεις'],quantity:['quantity','qty','quantite','ποσοτητα','bulkqty'],currency:['currency','purchase currency','devise','νομισμα'],country:['country','issuer','pays','emetteur','χωρα'],year:['year','annee','ετος'],mint:['mint','mint mark','mintmark','atelier','νομισματοκοπειο'],metal:['metal','composition','material','métal','μεταλλο'],weight_g:['weight','weight (g)','weight g','weight grams','poids','βαρος'],purity:['purity','fineness','καθαροτητα'],grade:['grade','grade score','condition grade','βαθμος'],cert_number:['certificate number','grade certificate number','cert number','certification number'],denomination:['denomination','denomination value','face value','ονομαστικη αξια'],serial:['serial','serial number','σειριακος αριθμος'],catalogue_ref:['catalogue ref','catalogue number','n#','numista id','numista number'],grading_company:['grading company','grading service'],condition:['condition','etat','κατασταση']};
const aliasMap=new Map(Object.entries(aliases).flatMap(([k,arr])=>[k,...arr].map(a=>[norm(a),k])));
const common=['name','category','cost','value','notes','quantity','currency'];
export function targetsFor(category){return [...new Set([...common,...fieldsFor(category).map(f=>f.key)])];}
export function autoMap(headers,category){const fields=new Set(targetsFor(category)),used=new Set();return headers.map(header=>{const target=aliasMap.get(norm(header));if(!target||!fields.has(target)||used.has(target))return '';used.add(target);return target;});}
const COMMON={name:['Όνομα','Name'],category:['Κατηγορία','Category'],cost:['Κόστος αγοράς (€)','Purchase cost (€)'],value:['Εκτίμηση (€)','Estimate (€)'],notes:['Σημειώσεις','Notes'],quantity:['Ποσότητα','Quantity'],currency:['Νόμισμα ποσών','Currency of the amounts']};
export function targetLabel(key,category){const f=fieldsFor(category).find(x=>x.key===key);return COMMON[key]??[f.el,f.en];}
const cat=raw=>CATEGORIES.find(c=>[c.value,c.el,c.en,c.id].some(x=>x&&norm(x)===norm(raw)))?.value;
const numeric=raw=>{const s=String(raw).trim();if(!/^-?\d+(?:[.,]\d+)?$/.test(s))fail('Μη έγκυρος ή ασαφής αριθμός: '+s.slice(0,40),'Invalid or ambiguous number: '+s.slice(0,40));const n=Number(s.replace(',','.'));return n;};
// 1,000 and 1.500 may mean thousands or decimals. Amounts have at most two decimals and counts have none, so such a row is reported.
function money(raw){const s=String(raw??'').trim();if(!s)return 0;const n=numeric(s);if(n<0||n>100000000||/[.,]\d{3,}$/.test(s))fail('Το ποσό πρέπει να είναι σε ευρώ, από 0 και πάνω, με έως δύο δεκαδικά και χωρίς διαχωριστικό χιλιάδων: '+s.slice(0,40),'The amount must be in EUR, 0 or more, with at most two decimals and no thousands separator: '+s.slice(0,40));return Math.round(n*100);}
const whole=raw=>{if(!/^-?\d+$/.test(String(raw).trim()))fail('Πρέπει να είναι ακέραιος αριθμός: '+String(raw).slice(0,40),'It must be a whole number: '+String(raw).slice(0,40));return Number(raw);};
// Do not use a catalogue type ID as a physical-item ID. Similar means review, never merge.
export function fingerprint(r){return JSON.stringify([r.category,norm(r.name),String(r.details?.year??''),norm(r.details?.mint),norm(r.details?.serial),norm(r.details?.cert_number)]);}
const part=(c,q,i)=>Math.floor(c/q)+(i<c%q?1:0);
export function prepareImport(parsed,{mapping,defaultCategory,amountMode='unit',existing=[],includeSimilar=false,makeId=()=>crypto.randomUUID()}={}){
 if(!CATEGORIES.some(x=>x.value===defaultCategory))fail('Επίλεξε έγκυρη κατηγορία.','Choose a valid default category.');
 if(!Array.isArray(mapping)||mapping.length!==parsed.headers.length||!mapping.includes('name')||new Set(mapping.filter(Boolean)).size!==mapping.filter(Boolean).length||mapping.some(t=>t&&!targetsFor(defaultCategory).includes(t)))fail('Αντιστοίχισε το όνομα και χρησιμοποίησε κάθε πεδίο μία φορά.','Map the name and use each field only once.');
 if(!['unit','total'].includes(amountMode))fail('Επίλεξε αν τα ποσά είναι ανά τεμάχιο ή ανά γραμμή CSV.','Choose whether amounts are per item or per CSV row.');
 const existingKeys=new Set(existing.map(fingerprint)),incoming=new Set(),out=[],issues=[],similar=[];let missing=0,expanded=0;
 for(const [index,line] of parsed.rows.entries()){
  const rowNo=index+2;
  try{
   if(line.length!==parsed.headers.length)fail('Ο αριθμός στηλών διαφέρει από τις επικεφαλίδες.','Column count differs from header.');
   const mapped=Object.fromEntries(mapping.map((key,i)=>[key,line[i].trim()]).filter(([key])=>key));
   const category=mapped.category?cat(mapped.category):defaultCategory;if(!category)fail('Άγνωστη κατηγορία: '+mapped.category.slice(0,40),'Unknown category: '+mapped.category.slice(0,40));
   const q=mapped.quantity?whole(mapped.quantity):1;if(q<1||q>MAX_ITEMS)fail('Μη έγκυρη ποσότητα ή πάνω από το τοπικό όριο.','Invalid quantity or exceeds local capacity.');
   if(mapped.currency&&!['eur','€'].includes(norm(mapped.currency)))fail('Το ποσό δεν είναι σε ευρώ. Μετέτρεψέ το πριν από την εισαγωγή.','Non-EUR amount: convert explicitly before importing.');
   const costs=money(mapped.cost),values=money(mapped.value),details={},fields=fieldsFor(category);
   let extras=[];for(let i=0;i<line.length;i++)if(line[i].trim()&&!mapping[i])extras.push(parsed.headers[i]+': '+line[i].trim());
   for(const [key,val] of Object.entries(mapped)){
    if(common.includes(key)||!val)continue;const f=fields.find(x=>x.key===key);if(!f){extras.push(key+': '+val);continue;}
    if(f.type==='select'){const option=f.options.find(o=>o.some(x=>norm(x)===norm(val)));if(!option){extras.push(f.en+': '+val);continue;}details[key]=option[0];}
    else if(key==='year')details[key]=whole(val);
    // 7,988 is a decimal in a file with semicolons. In other files it is kept as a note.
    else if(f.type==='number'&&/^-?[1-9]\d*,\d{3}$/.test(val)&&parsed.delimiter!==';')extras.push(f.en+': '+val);
    else if(f.type==='number')details[key]=numeric(val);
    else details[key]=val;
   }
   if(!mapped.cost)extras.push('Purchase cost not supplied / Δεν δόθηκε κόστος αγοράς');if(!mapped.value)extras.push('Estimate not supplied / Δεν δόθηκε εκτίμηση');
   if(q>1)extras.push('Imported quantity / Ποσότητα CSV: '+q);
   const notes=[mapped.notes,...extras].filter(Boolean).join('\n');
   const first=item({name:mapped.name,category,notes,details,cost:(amountMode==='total'?part(costs,q,0):costs)/100,value:(amountMode==='total'?part(values,q,0):values)/100},'preview');
   const fp=fingerprint(first);if(existingKeys.has(fp)||incoming.has(fp)){similar.push({row:rowNo,quantity:q,name:first.name});if(!includeSimilar)continue;}
   if(existing.length+out.length+q>MAX_ITEMS)fail('Όριο τοπικής συλλογής: '+MAX_ITEMS+' εγγραφές.','Local collection limit: '+MAX_ITEMS+' records.');
   const batch=Array.from({length:q},(_,i)=>item({...first,cost:(amountMode==='total'?part(costs,q,i):costs)/100,value:(amountMode==='total'?part(values,q,i):values)/100},makeId()));
   out.push(...batch);incoming.add(fp);expanded+=q; if(!mapped.cost||!mapped.value)missing+=q;
  }catch(e){issues.push({row:rowNo,el:e.message,en:e.en??e.message});}
 }
 return {items:out,issues,similar,missing,expanded};
}
// CSV formula injection protection for user-entered text. Own JSON remains lossless.
const cell=v=>{let s=String(v??'');if(typeof v!=='number'&&/^\s*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function exportCSV(rows){const keys=[...new Set(rows.flatMap(r=>Object.keys(r.details??{})))];return '\uFEFF'+[['Name','Category','Cost','Value','Notes',...keys],...rows.map(r=>[r.name,r.category,r.cost,r.value,r.notes,...keys.map(k=>r.details?.[k]??'')])].map(r=>r.map(cell).join(',')).join('\r\n');}
