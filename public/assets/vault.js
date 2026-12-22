import{cats,MAX_ITEMS,item,decode,encode,totals,profit}from './model.mjs';
const key='coinvault-alpha-v1';const $=id=>document.getElementById(id);const fmt=x=>new Intl.NumberFormat('el-GR',{style:'currency',currency:'EUR'}).format(x);
let rows=[],edit=null,available=true;
const say=t=>$('status').textContent=t;
function load(){try{const saved=localStorage.getItem(key);rows=saved?decode(saved):[];available=true;}catch(e){available=false;say('Η τοπική αποθήκευση δεν είναι διαθέσιμη ή περιέχει μη έγκυρα δεδομένα. Δεν θα αντικατασταθεί αυτόματα.');}}
load();
function save(next){if(!available)throw new Error('Αποθήκευση μη διαθέσιμη.');localStorage.setItem(key,encode(next));rows=next;render();changed();}
// Tells the optional cloud sync (autosync.js) that this tab wrote the vault.
function changed(){window.dispatchEvent(new Event('vault:changed'));}
function node(tag,text){const n=document.createElement(tag);n.textContent=text;return n}
function reset(){edit=null;$('item-form').reset();$('form-heading').textContent='Νέο αντικείμενο';$('cancel-edit').hidden=true;}
function render(){const t=totals(rows);$('count').textContent=t.count;$('cost').textContent=fmt(t.cost);$('value').textContent=fmt(t.value);
 const q=$('filter').value.toLocaleLowerCase('el');const grid=$('items');grid.replaceChildren();
 const filtered=rows.filter(v=>(v.name+' '+v.category).toLocaleLowerCase('el').includes(q));if(!filtered.length){grid.append(node('p','Δεν βρέθηκαν αντικείμενα.'));return;}
 for(const r of filtered){const card=node('article','');card.className='card';card.append(node('small',r.category),node('h3',r.name),node('p','Κόστος '+fmt(r.cost)+' · Εκτίμηση '+fmt(r.value)));if(r.notes)card.append(node('p',r.notes));const actions=node('div','');actions.className='actions';const change=node('button','Επεξεργασία');change.addEventListener('click',()=>{edit=r.id;for(const k of ['name','category','cost','value','notes'])$('item-form').elements[k].value=r[k];$('form-heading').textContent='Επεξεργασία αντικειμένου';$('cancel-edit').hidden=false;$('item-form').elements.name.focus();});const del=node('button','Διαγραφή');del.addEventListener('click',()=>{if(confirm('Διαγραφή αυτού του αντικειμένου;'))try{save(rows.filter(x=>x.id!==r.id));if(edit===r.id)reset();say('Διαγράφηκε.');}catch(e){say(e.message);}});actions.append(change,del);card.append(actions);grid.append(card)}
}
$('item-form').addEventListener('submit',e=>{e.preventDefault();try{if(!edit&&rows.length>=MAX_ITEMS)throw new Error('Συμπληρώθηκε το τοπικό όριο 1000 αντικειμένων.');const data=Object.fromEntries(new FormData(e.target));const r=item(data,edit||crypto.randomUUID());save(edit?rows.map(x=>x.id===edit?r:x):[...rows,r]);reset();say('Αποθηκεύτηκε σε αυτόν τον browser.');}catch(e){say(e.message)}});
$('cancel-edit').addEventListener('click',reset);$('filter').addEventListener('input',render);
$('export').addEventListener('click',()=>{const u=URL.createObjectURL(new Blob([encode(rows)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download='coinvault-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);say('Το αντίγραφο δημιουργήθηκε.')});
$('import').addEventListener('change',async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>2*1024*1024)throw new Error('Μέγιστο μέγεθος 2MB.');const next=decode(await f.text());if(!confirm('Η εισαγωγή θα αντικαταστήσει '+rows.length+' εγγραφές. Έχεις κρατήσει αντίγραφο;'))return;localStorage.setItem(key,encode(next));available=true;rows=next;reset();render();changed();say('Εισήχθησαν '+rows.length+' εγγραφές.');}catch(err){say('Η εισαγωγή απέτυχε: '+err.message)}finally{e.target.value=''}});
$('clear').addEventListener('click',()=>{if(!confirm('Να διαγραφούν οριστικά όλα τα τοπικά αντικείμενα;'))return;try{localStorage.removeItem(key);rows=[];available=true;reset();render();say('Διαγράφηκαν τα τοπικά δεδομένα.');}catch(e){say(e.message)}});
function calc(){try{$('profit').textContent=fmt(profit(Object.fromEntries(['sale','buy','fee','other'].map(id=>[id,$(id).value]))));}catch(e){$('profit').textContent='Μη έγκυρη εισαγωγή';}}
// Another tab wrote the vault: reload it, so the next save here does not drop that change.
window.addEventListener('storage',e=>{if(e.key!==key&&e.key!==null)return;load();if(edit&&!rows.some(r=>r.id===edit)){reset();say('Το αντικείμενο που επεξεργαζόσουν διαγράφηκε σε άλλη καρτέλα.');}render();});
for(const id of ['sale','buy','fee','other'])$(id).addEventListener('input',calc);render();calc();
