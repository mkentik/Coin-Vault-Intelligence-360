import {CATEGORIES,fieldsFor} from './categories.mjs';
import {COMMON,isDate} from './records.mjs';
export const cats=CATEGORIES.map(c=>c.value);
export const MAX_ITEMS=1000;
const numeric=x=>{if(typeof x==='number')return x;if(typeof x==='string'&&/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(x.trim()))return Number(x);return NaN};
const fail=(el,en)=>{throw Object.assign(new Error(el),{en})};
const money=x=>{const n=numeric(x);if(!Number.isFinite(n)||n<0||n>100000000)fail('Μη έγκυρο ποσό.','Invalid amount.');return Math.round(n*100)/100};
// Fields of the category and the shared ones. Deny by default: unknown keys and wrong types are rejected.
function details(raw,category){
 if(raw==null)return {};
 if(typeof raw!=='object'||Array.isArray(raw))fail('Μη έγκυρα στοιχεία κατηγορίας.','Invalid category details.');
 const fields=[...fieldsFor(category),...COMMON],out={};
 for(const key of Object.keys(raw))if(!fields.some(f=>f.key===key))fail('Άγνωστο πεδίο: '+key.slice(0,40),'Unknown field: '+key.slice(0,40));
 for(const f of fields){
  let v=Object.hasOwn(raw,f.key)?raw[f.key]:undefined;
  if(typeof v==='string')v=v.trim();
  if(v===undefined||v===null||v==='')continue;
  if(f.type==='number'){const n=typeof v==='number'?v:/^-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(v)?Number(v):NaN;
   if(!Number.isFinite(n)||n<f.min||n>f.max||(f.integer&&!Number.isInteger(n)))fail('Μη έγκυρος αριθμός: '+f.el,'Invalid number: '+f.en);out[f.key]=n;}
  else if(f.type==='money')out[f.key]=money(v);
  else if(f.type==='date'){if(typeof v!=='string'||!isDate(v))fail('Μη έγκυρη ημερομηνία: '+f.el,'Invalid date: '+f.en);out[f.key]=v;}
  else if(typeof v!=='string'||v.length>(f.chars??120)||(f.type==='select'&&!f.options.some(o=>o[0]===v)))fail('Μη έγκυρη τιμή: '+f.el,'Invalid value: '+f.en);
  else out[f.key]=v;
 }
 return out;
}
export function item(raw,id){
 if(!raw||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>120||!cats.includes(raw.category))fail('Μη έγκυρο όνομα ή κατηγορία.','Invalid name or category.');
 if(typeof id!=='string'||!id||id.length>100)fail('Μη έγκυρο ID.','Invalid ID.');
 const notes=raw.notes==null?'':raw.notes;if(typeof notes!=='string'||notes.length>1000)fail('Μη έγκυρες σημειώσεις.','Invalid notes.');
 return {id,name:raw.name.trim(),category:raw.category,cost:money(raw.cost),value:money(raw.value),notes,details:details(raw.details,raw.category)};
}
export function decode(text){
 let raw;try{raw=JSON.parse(text)}catch{fail('Το αρχείο δεν είναι έγκυρο JSON.','The file is not valid JSON.')}if(!raw||raw.version!==1||!Array.isArray(raw.items)||raw.items.length>MAX_ITEMS)fail('Μη συμβατό ή πολύ μεγάλο αντίγραφο.','Incompatible or oversized backup.');
 const seen=new Set();return raw.items.map(r=>{const v=item(r,r?.id);if(seen.has(v.id))fail('Διπλό ID.','Duplicate ID.');seen.add(v.id);return v;});
}
// history: only in the file of a backup. Versions before it read the items and ignore the rest.
export function encode(items,history){return JSON.stringify({version:1,items,...(history?.length?{history}:{})},null,2)}
export function profit({sale,buy,fee,other}){const f=numeric(fee);if(!Number.isFinite(f)||f<0||f>100)fail('Μη έγκυρη προμήθεια.','Invalid fee.');return Math.round((money(sale)-money(sale)*f/100-money(buy)-money(other))*100)/100}
