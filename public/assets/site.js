const search=document.querySelector('#knowledge-search');
if(search)search.addEventListener('input',()=>{const q=search.value.toLocaleLowerCase('el').trim();for(const item of document.querySelectorAll('[data-knowledge]'))item.hidden=!item.textContent.toLocaleLowerCase('el').includes(q);});
if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('/sw.js').catch(()=>{/* local use remains available if registration fails */});
try{const theme=localStorage.getItem('cv-theme');if(theme==='dark'||theme==='light')document.documentElement.dataset.theme=theme;}catch{/* storage blocked: follow the device theme */}
