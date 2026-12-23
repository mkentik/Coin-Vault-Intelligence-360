// Offline CSV import. No network, credentials, or AI. Model validation is authoritative.
import {item, MAX_ITEMS} from './model.mjs';
import {CATEGORIES, fieldsFor} from './categories.mjs';
export const MAX_CSV_BYTES=2*1024*1024;
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/[\s_]+/g,' ');
// Strict CSV with quoted fields, embedded CR/LF and escaped double quotes.
function parse(text,sep){
 const table=[];let row=[],cell='',quote=false,closed=false;
 const finish=()=>{row.push(cell);cell='';closed=false;};
 const line=()=>{finish();if(row.some(x=>x.trim()))table.push(row);row=[];if(table.length>10001)throw Error('Too many CSV rows (10,000 maximum).');};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quote){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quote=false;closed=true;}}else cell+=c;continue;}
  if(c===sep){finish();continue;}if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;line();continue;}
  if(closed)throw Error('Unexpected character after quoted CSV field.');
  if(c==='"'){if(cell)throw Error('Unexpected quote in CSV.');quote=true;continue;}cell+=c;
 }
 if(quote)throw Error('Unclosed quote in CSV.');if(row.length||cell||closed)line();
 if(table.length<2||table[0].length<2||table[0].length>100)throw Error('CSV needs a header, at least two columns and one data row.');
 return table;
}
export function readCSV(raw){
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>MAX_CSV_BYTES)throw Error('Maximum CSV size: 2 MiB.');
 const text=raw.replace(/^\uFEFF/,'');let candidates=[];
 for(const delimiter of [',',';','\t']){try{const [headers,...rows]=parse(text,delimiter);const consistent=rows.filter(r=>r.length===headers.length).length;candidates.push({headers,rows,delimiter,score:consistent/rows.length});}catch{/* try next separator */}}
 candidates.sort((a,b)=>b.score-a.score||b.headers.length-a.headers.length);
 if(!candidates.length)throw Error('Unrecognised CSV format. Use comma, semicolon or tab and UTF-8.');
 return candidates[0];
}
const aliases={name:['title','name','coin name','nom','titre','ονομα','τιτλος','description'],category:['category','item type','type of item','categorie','κατηγορια'],cost:['cost','purchase price','price paid','acquisition price','purchase cost','prix achat','κοστος αγορας','τιμη αγορας'],value:['value','estimated value','market value','valuation','estimation','εκτιμηση','αξια'],notes:['notes','comment','comments','remarks','σημειωσεις'],quantity:['quantity','qty','quantite','ποσοτητα','bulkqty'],currency:['currency','purchase currency','devise','νομισμα'],country:['country','issuer','pays','emetteur','χωρα'],year:['year','annee','ετος'],mint:['mint','mint mark','mintmark','atelier','νομισματοκοπειο'],metal:['metal','composition','material','métal','μεταλλο'],weight_g:['weight','weight (g)','weight g','weight grams','poids','βαρος'],purity:['purity','fineness','καθαροτητα'],grade:['grade','grade score','condition grade','βαθμος'],cert_number:['certificate number','grade certificate number','cert number','certification number'],denomination:['denomination','denomination value','face value','ονομαστικη αξια'],serial:['serial','serial number','σειριακος αριθμος'],catalogue_ref:['catalogue ref','catalogue number','n#','numista id','numista number'],grading_company:['grading company','grading service'],condition:['condition','etat','κατασταση']};
const aliasMap=new Map(Object.entries(aliases).flatMap(([k,arr])=>[k,...arr].map(a=>[norm(a),k])));
const common=['name','category','cost','value','notes','quantity','currency'];
export function targetsFor(category){return [...new Set([...common,...fieldsFor(category).map(f=>f.key)])];}
export function autoMap(headers,category){const fields=new Set(targetsFor(category)),used=new Set();return headers.map(header=>{const target=aliasMap.get(norm(header));if(!target||!fields.has(target)||used.has(target))return '';used.add(target);return target;});}
const cat=raw=>CATEGORIES.find(c=>[c.value,c.el,c.en,c.id].some(x=>x&&norm(x)===norm(raw)))?.value;
const numeric=raw=>{const s=String(raw).trim();if(!/^-?\d+(?:[.,]\d+)?$/.test(s))throw Error('Invalid or ambiguous number: '+s.slice(0,40));const n=Number(s.replace(',','.'));if(!Number.isFinite(n))throw Error('Invalid number');return n;};
function money(raw){if(!String(raw??'').trim())return 0;const n=numeric(raw);if(n<0||n>100000000||Math.abs(n*100-Math.round(n*100))>1e-5)throw Error('Money requires a nonnegative EUR amount with at most two decimals.');return Math.round(n*100);}
// Do not use a catalogue type ID as a physical-item ID. Similar means review, never merge.
export function fingerprint(r){return JSON.stringify([r.category,norm(r.name),String(r.details?.year??''),norm(r.details?.mint),norm(r.details?.serial),norm(r.details?.cert_number)]);}
const part=(c,q,i)=>Math.floor(c/q)+(i<c%q?1:0);
export function prepareImport(parsed,{mapping,defaultCategory,amountMode='unit',existing=[],includeSimilar=false,makeId=()=>crypto.randomUUID()}={}){
 if(!CATEGORIES.some(x=>x.value===defaultCategory))throw Error('Choose a valid default category.');
 if(!Array.isArray(mapping)||mapping.length!==parsed.headers.length||!mapping.includes('name')||new Set(mapping.filter(Boolean)).size!==mapping.filter(Boolean).length||mapping.some(t=>t&&!targetsFor(defaultCategory).includes(t)))throw Error('Map the name and use each permitted target only once.');
 if(!['unit','total'].includes(amountMode))throw Error('Choose whether amounts are per item or per CSV row.');
 const existingKeys=new Set(existing.map(fingerprint)),incoming=new Set(),out=[],issues=[],similar=[];let missing=0,expanded=0;
 for(const [index,line] of parsed.rows.entries()){
  const rowNo=index+2;
  try{
   if(line.length!==parsed.headers.length)throw Error('Column count differs from header.');
   const mapped=Object.fromEntries(mapping.map((key,i)=>[key,line[i].trim()]).filter(([key])=>key));
   const category=mapped.category?cat(mapped.category):defaultCategory;if(!category)throw Error('Unknown category: '+mapped.category.slice(0,40));
   const q=mapped.quantity?numeric(mapped.quantity):1;if(!Number.isInteger(q)||q<1||q>MAX_ITEMS)throw Error('Invalid quantity or exceeds local capacity.');
   if(mapped.currency&&!['eur','€'].includes(norm(mapped.currency)))throw Error('Non-EUR amount: convert explicitly before importing.');
   const costs=money(mapped.cost),values=money(mapped.value),details={},fields=fieldsFor(category);
   let extras=[];for(let i=0;i<line.length;i++)if(line[i].trim()&&!mapping[i])extras.push(parsed.headers[i]+': '+line[i].trim());
   for(const [key,val] of Object.entries(mapped)){
    if(common.includes(key)||!val)continue;const f=fields.find(x=>x.key===key);if(!f){extras.push(key+': '+val);continue;}
    if(f.type==='select'){const option=f.options.find(o=>o.some(x=>norm(x)===norm(val)));if(!option){extras.push(f.en+': '+val);continue;}details[key]=option[0];}
    else if(f.type==='number')details[key]=numeric(val);
    else details[key]=val;
   }
   if(!mapped.cost)extras.push('Purchase cost not supplied / Δεν δόθηκε κόστος αγοράς');if(!mapped.value)extras.push('Estimate not supplied / Δεν δόθηκε εκτίμηση');
   if(q>1)extras.push('Imported quantity / Ποσότητα CSV: '+q);
   const notes=[mapped.notes,...extras].filter(Boolean).join('\n');
   const first=item({name:mapped.name,category,notes,details,cost:(amountMode==='total'?part(costs,q,0):costs)/100,value:(amountMode==='total'?part(values,q,0):values)/100},'preview');
   const fp=fingerprint(first);if(existingKeys.has(fp)||incoming.has(fp)){similar.push({row:rowNo,quantity:q,name:first.name});if(!includeSimilar)continue;}
   if(existing.length+out.length+q>MAX_ITEMS)throw Error('Local collection limit: '+MAX_ITEMS+' records.');
   const batch=Array.from({length:q},(_,i)=>item({...first,cost:(amountMode==='total'?part(costs,q,i):costs)/100,value:(amountMode==='total'?part(values,q,i):values)/100},makeId()));
   out.push(...batch);incoming.add(fp);expanded+=q; if(!mapped.cost||!mapped.value)missing+=q;
  }catch(e){issues.push({row:rowNo,message:e.en??e.message});}
 }
 return {items:out,issues,similar,missing,expanded};
}
// CSV formula injection protection for user-entered text. Own JSON remains lossless.
const cell=v=>{let s=String(v??'');if(typeof v!=='number'&&/^\s*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function exportCSV(rows){const keys=[...new Set(rows.flatMap(r=>Object.keys(r.details??{})))];return '\uFEFF'+[['Name','Category','Cost','Value','Notes',...keys],...rows.map(r=>[r.name,r.category,r.cost,r.value,r.notes,...keys.map(k=>r.details?.[k]??'')])].map(r=>r.map(cell).join(',')).join('\r\n');}
