// Home page: the display case, the sign-up notice and the language and theme buttons.
const root=document.documentElement,$=id=>document.getElementById(id);
const save=(k,v)=>{try{localStorage.setItem(k,v)}catch{/* private mode: the choice lasts for this visit */}};
const read=k=>{try{return localStorage.getItem(k)}catch{return null}};
const slots=[...document.querySelectorAll('.slot')];
const texts=[...document.querySelectorAll('[data-en]')].map(el=>[el,el.textContent,el.dataset.en]);
let lang=read('cv-lang')==='en'?'en':'el',picked=slots[0];
const dark=()=>root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
function paint(){
  const en=lang==='en';
  root.lang=lang;
  for(const [el,el_,en_] of texts)el.textContent=en?en_:el_;
  $('lang').textContent=en?'Ελληνικά':'English';
  $('theme').textContent=dark()?(en?'Light theme':'Ανοιχτό θέμα'):(en?'Dark theme':'Σκούρο θέμα');
  const d=picked.dataset,name=d[en?'nameEn':'name'];
  $('cp').src=d.img;$('cp').alt=name;$('cn').textContent=name;$('ct').textContent=d[en?'textEn':'text'];
  for(const s of slots)s.setAttribute('aria-pressed',String(s===picked));
}
for(const s of slots)s.addEventListener('click',()=>{picked=s;paint()});
$('lang').addEventListener('click',()=>{lang=lang==='el'?'en':'el';save('cv-lang',lang);paint()});
$('theme').addEventListener('click',()=>{root.dataset.theme=dark()?'light':'dark';save('cv-theme',root.dataset.theme);paint()});
$('signup')?.addEventListener('click',()=>{$('soon').hidden=false});
paint();
