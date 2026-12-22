export const cats=['Νομίσματα','Χαρτονομίσματα','Γραμματόσημα','Κάρτες TCG','Μετάλλια','Καρτ ποστάλ','Ρολόγια','Άλλα'];
export const MAX_ITEMS=1000;
const numeric=x=>{if(typeof x==='number')return x;if(typeof x==='string'&&/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(x.trim()))return Number(x);return NaN};
const money=x=>{const n=numeric(x);if(!Number.isFinite(n)||n<0||n>100000000)throw new Error('Μη έγκυρο ποσό.');return Math.round(n*100)/100};
export function item(raw,id){
 if(!raw||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>120||!cats.includes(raw.category))throw new Error('Μη έγκυρο όνομα ή κατηγορία.');
 if(typeof id!=='string'||!id||id.length>100)throw new Error('Μη έγκυρο ID.');
 const notes=raw.notes==null?'':raw.notes;if(typeof notes!=='string'||notes.length>1000)throw new Error('Μη έγκυρες σημειώσεις.');
 return {id,name:raw.name.trim(),category:raw.category,cost:money(raw.cost),value:money(raw.value),notes};
}
export function decode(text){
 const raw=JSON.parse(text);if(!raw||raw.version!==1||!Array.isArray(raw.items)||raw.items.length>MAX_ITEMS)throw new Error('Μη συμβατό ή πολύ μεγάλο αντίγραφο.');
 const seen=new Set();return raw.items.map(r=>{const v=item(r,r?.id);if(seen.has(v.id))throw new Error('Διπλό ID.');seen.add(v.id);return v;});
}
export function encode(items){return JSON.stringify({version:1,items},null,2)}
export function totals(items){return items.reduce((a,x)=>({count:a.count+1,cost:Math.round((a.cost+x.cost)*100)/100,value:Math.round((a.value+x.value)*100)/100}),{count:0,cost:0,value:0})}
export function profit({sale,buy,fee,other}){const f=numeric(fee);if(!Number.isFinite(f)||f<0||f>100)throw new Error('Μη έγκυρη προμήθεια.');return Math.round((money(sale)-money(sale)*f/100-money(buy)-money(other))*100)/100}
