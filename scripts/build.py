"""Generate a dependency-free, static, Greek-first CoinVault website."""
from pathlib import Path
from html import escape
import json
import hashlib
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public'
OUT.mkdir(exist_ok=True)
NAV=[('/','Αρχική'),('/knowledge/','Εγκυκλοπαίδεια'),('/blog/','Blog'),('/books/','Βιβλία'),('/community/','Κοινότητα'),('/marketplace/','Marketplace'),('/pricing/','Συνδρομές'),('/app/','Η συλλογή μου')]
SOCIAL=[('Facebook','Η ομάδα συλλεκτών','https://www.facebook.com/share/g/1CVeZWr61K/','f'),('TikTok','@captain_collector.gr','https://www.tiktok.com/@captain_collector.gr?_r=1&_t=ZS-9CRKBN9wcWy','♪'),('Instagram','@captain_collector.gr','https://www.instagram.com/captain_collector.gr?jplx=bjVwa25odDZjc2Ny','◎')]
BOOK='https://mkentik.gumroad.com/l/xrpzu'
PLANS=[('Starter','2,99','29,99',15,'Οργανωμένη συλλογή και βασικές εκτιμήσεις'),('Collector','4,99','49,99',35,'Συγκρίσεις και περισσότερα εργαλεία συλλογής'),('Intelligence','8,99','89,99',80,'Προηγμένες αναλύσεις με τεκμηρίωση'),('Dealer','19,99','199,99',180,'Εργαλεία εμπόρου και διαχείριση inventory')]
ARTICLES=[
('valuation','Πώς να συγκρίνεις τιμές συλλεκτικών','Οι ζητούμενες τιμές δεν είναι ολοκληρωμένες πωλήσεις.',[
('Σωστή ταυτοποίηση','Σημείωσε κατηγορία, έκδοση, έτος, παραλλαγή και κατάσταση. Σύγκρινε αντικείμενα με αντίστοιχα χαρακτηριστικά.'),
('Ζητούμενη και πραγματοποιημένη τιμή','Η τιμή μιας αγγελίας εκφράζει την πρόθεση του πωλητή. Για τεκμηριωμένη εκτίμηση, ξεχώρισε τις ολοκληρωμένες πωλήσεις και κατέγραψε την ημερομηνία, την πηγή και τις προμήθειες.'),
('Αβεβαιότητα','Αν δεν διαθέτεις αρκετές συγκρίσεις, μην αντιμετωπίζεις μια μεμονωμένη τιμή ως βεβαιότητα. Η προσωπική καταγραφή δεν είναι πιστοποιημένη αποτίμηση.')]),
('first-collection','Πώς να οργανώσεις την πρώτη σου συλλογή','Από το πρώτο αντικείμενο μέχρι το ψηφιακό αρχείο.',[
('Καταγραφή','Δώσε σε κάθε αντικείμενο ένα σαφές όνομα, κατηγορία, περιγραφή και κόστος αγοράς. Κράτησε παραστατικά όταν υπάρχουν.'),
('Προστασία προσωπικών δεδομένων','Μην κοινοποιείς διευθύνσεις φύλαξης, ολόκληρη την αξία της συλλογής ή στοιχεία ταυτότητας. Κράτησε ασφαλές αντίγραφο και έλεγξε ποιος έχει πρόσβαση στη συσκευή σου.'),
('Τακτική ενημέρωση','Η αξία μπορεί να αλλάξει. Ξεχώρισε την καταχωρισμένη ενδεικτική εκτίμηση από πραγματική πώληση.')]),
('safe-trading','Τι να ελέγχεις πριν αγοράσεις συλλεκτικά','Προέλευση, κατάσταση, πωλητής και όροι συναλλαγής.',[
('Ταυτότητα και αντικείμενο','Η ταυτοποίηση του πωλητή είναι διαφορετική από την απόδειξη κατοχής και την πιστοποίηση γνησιότητας του αντικειμένου.'),
('Διαφάνεια','Ζήτησε επαρκή περιγραφή και φωτογραφίες. Έλεγξε το τελικό ποσό, τη μέθοδο πληρωμής, την αποστολή και τους όρους επιστροφής.'),
('Απόφαση','Για αμφίβολα ή σημαντικής αξίας αντικείμενα, αναζήτησε κατάλληλο ανεξάρτητο ειδικό. Καμία διαδικασία δεν αποκλείει κάθε απάτη.')]),
('show-and-tell','Show & Tell: η ιστορία της συλλογής σου','Μοιράσου ιστορίες χωρίς να εκθέτεις ιδιωτικά στοιχεία.',[
('Το πρώτο σου αντικείμενο','Ποιο ήταν το πρώτο συλλεκτικό που σου έδωσε το κίνητρο να συνεχίσεις; Μοιράσου την ιστορία και μια εικόνα στην ομάδα.'),
('Σεβασμός','Εξήγησε τι γνωρίζεις και τι δεν γνωρίζεις. Απόφυγε δημόσιες εκτιμήσεις χωρίς επαρκή τεκμηρίωση.')])]
KNOWLEDGE=[
('coins','Νομίσματα','Ταυτοποίηση με χώρα, έτος, αξία, νομισματοκοπείο και παραλλαγή.'),
('banknotes','Χαρτονομίσματα','Έκδοση, σειριακός αριθμός, υπογραφές, υδατόσημα και κατάσταση.'),
('stamps','Γραμματόσημα','Οδόντωση, εκδόσεις, ακυρώσεις, υλικό και κατάσταση.'),
('cards','Συλλεκτικές κάρτες','Σειρά, έκδοση, αριθμός κάρτας, raw ή graded.'),
('medals','Μετάλλια και tokens','Έκδοση, σκοπός, υλικό και τεκμηρίωση προέλευσης.'),
('valuation terms','Όροι αποτίμησης','Asking = ζητούμενη τιμή. Sold = ολοκληρωμένη πώληση. Net proceeds = εισπρακτέο μετά από συγκεκριμένα έξοδα.')]
def link(url,label,primary=False,external=False):
    return '<a class="button '+('primary' if primary else '')+'" href="'+escape(url,quote=True)+'"'+(' target="_blank" rel="noopener noreferrer"' if external else '')+'>'+escape(label)+(' ↗' if external else '')+'</a>'
def section(title,sub,content):
    return '<section class="section"><div class="section-title"><h2>'+escape(title)+'</h2><p>'+escape(sub)+'</p></div>'+content+'</section>'
def grid(items):return '<div class="grid">'+''.join(items)+'</div>'
def card(title,desc,action='',symbol=''):
    return '<article class="card">'+('<span class="glyph" aria-hidden="true">'+escape(symbol)+'</span>' if symbol else '')+'<h3>'+escape(title)+'</h3><p>'+escape(desc)+'</p>'+action+'</article>'
def socials():
    return grid([card(n,desc,link(url,'Άνοιγμα '+n,external=True),sym) for n,desc,url,sym in SOCIAL])
def book():
    return '<div class="book"><div class="book-cover"><small>CAPTAIN COLLECTOR</small><strong>THE GOLD<br>SOVEREIGN<br>BLUEPRINT</strong><span>£</span><small>MANOS KENTIKELENIS</small></div><div><span class="kicker">Ψηφιακός οδηγός · ενδεικτική απεικόνιση</span><h2>The Gold Sovereign Blueprint</h2><p>Ο οδηγός του Μάνου Κεντικελένη για αναγνώριση, αποτίμηση, σπανιότητα και πιστοποίηση χρυσών λιρών.</p><p><strong class="price">Από €1,99</strong> · η ισχύουσα τιμή εμφανίζεται στο Gumroad.</p>'+link(BOOK,'Αγορά μέσω Gumroad',True,True)+'</div></div>'
def article_card(a):
    slug,title,desc,_=a
    return card(title,desc,link('/blog/'+slug+'/','Διάβασε τον οδηγό'),'✦')
def page(path,title,description,body,js='',noindex=False):
    target=OUT/path.strip('/')/'index.html' if path!='/' else OUT/'index.html'
    target.parent.mkdir(parents=True,exist_ok=True)
    links=''.join('<a href="'+u+'"'+(' aria-current="page"' if path==u else '')+'>'+escape(t)+'</a>' for u,t in NAV)
    html=f"""<!doctype html>
<html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="{escape(description,quote=True)}"><meta name="theme-color" content="#153a2c"><meta name="robots" content="{'noindex,nofollow' if noindex else 'noindex,follow'}"><title>{escape(title)} | CoinVault Intelligence</title><link rel="icon" href="/assets/icon-192.png"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/assets/icon-192.png"><link rel="stylesheet" href="/assets/style.css"></head>
<body><a class="skip" href="#main">Μετάβαση στο περιεχόμενο</a><header class="header"><div class="frame"><div class="top"><a href="/" class="brand"><span class="brand-mark">C</span><span>CoinVault<small>INTELLIGENCE</small></span></a><a href="/app/" class="button primary">Άνοιγμα εφαρμογής →</a></div><nav aria-label="Κύρια πλοήγηση">{links}</nav></div></header>
<main id="main" class="frame">{body}</main>
<footer class="frame footer"><div><strong>CoinVault Intelligence · Alpha</strong><p>Captain Collector · δωρεάν εκπαιδευτικό περιεχόμενο.</p><p>Τοπική δοκιμαστική εφαρμογή, χωρίς πραγματικές συνδρομές ή συναλλαγές.</p></div><div><a href="/privacy/">Ιδιωτικότητα & περιορισμοί</a><br><a href="/community/">Επίσημα κοινωνικά κανάλια</a></div></footer><script type="module" src="/assets/site.js"></script>{js}</body></html>"""
    target.write_text(html,encoding='utf-8')
def intro(title,desc):
    return '<div class="intro"><span class="kicker">CoinVault Intelligence</span><h1>'+escape(title)+'</h1><p>'+escape(desc)+'</p></div>'
hero='<section class="hero"><div><span class="kicker">COINVAULT INTELLIGENCE</span><h1>Κάθε συλλογή.<br>Μία ιστορία.</h1><p>Οργάνωσε τα συλλεκτικά σου, γνώρισε την ιστορία τους και πάρε πιο τεκμηριωμένες αποφάσεις.</p><div class="actions">'+link('/app/','Δοκίμασε το δωρεάν Vault',True)+link('/knowledge/','Εξερεύνησε τη γνώση')+'</div><small>Alpha · τοπική αποθήκευση, χωρίς λογαριασμό ή χρέωση</small></div><div class="hero-art" aria-label="Στιλιζαρισμένη απεικόνιση νομισμάτων"><div class="medal gold">Α</div><div class="medal silver">VI</div></div></section>'
page('/','Η αρχική σελίδα','Συλλεκτισμός, εγκυκλοπαίδεια, blog και ψηφιακό vault.',hero+section('Ο κόσμος του συλλεκτισμού','Ξεκίνα με όσα είναι διαθέσιμα τώρα.',grid([card('Collection Vault','Καταγραφή αντικειμένων, κόστους και ενδεικτικής αξίας.',link('/app/','Άνοιγμα Vault'),'◈'),card('Εγκυκλοπαίδεια','Ελεύθερη γνώση και βασικοί όροι.',link('/knowledge/','Εξερεύνηση'),'Α'),card('Marketplace','Προγραμματισμένη λειτουργία· χωρίς αγοραπωλησίες στην alpha.',link('/marketplace/','Σχέδιο αγοράς'),'◇')]))+section('Βιβλία Captain Collector','Ο δικός σου οδηγός για τις χρυσές λίρες.',book())+section('CoinVault Journal','Πρωτότυποι εισαγωγικοί οδηγοί.',grid([article_card(a) for a in ARTICLES[:3]]))+section('Συνδέσου με την κοινότητα','Τα επίσημα κανάλια Captain Collector.',socials()))
page('/knowledge/','Εγκυκλοπαίδεια','Δωρεάν συλλεκτική γνώση.',intro('CoinVault Encyclopedia','Βασικές έννοιες συλλεκτισμού. Αρχική έκδοση, όχι πλήρης επιστημονικός κατάλογος.')+'<label for="knowledge-search">Αναζήτηση στις ενότητες</label><input id="knowledge-search" type="search" placeholder="π.χ. grading, νομίσματα"><div class="grid" id="knowledge-grid">'+''.join('<article class="card" data-knowledge><h2>'+escape(t)+'</h2><p>'+escape(d)+'</p></article>' for _,t,d in KNOWLEDGE)+'</div>'+section('Σχετικός οδηγός','Το βιβλίο του Captain Collector.',book()))
page('/blog/','CoinVault Journal','Πρωτότυποι οδηγοί και συλλεκτικές ιστορίες.',intro('CoinVault Journal','Οδηγοί, γνώση και ιστορίες συλλεκτών.')+grid([article_card(a) for a in ARTICLES])+section('Βιβλίο','Προτεινόμενος οδηγός.',book()))
for slug,title,desc,sections in ARTICLES:
    page('/blog/'+slug+'/',title,desc,'<article class="reading">'+intro(title,desc)+''.join('<h2>'+escape(h)+'</h2><p>'+escape(p)+'</p>' for h,p in sections)+link('/app/','Δοκίμασε το Vault',True)+link('/blog/','Όλα τα άρθρα')+'</article>')
page('/books/','Βιβλία & Εκδόσεις','The Gold Sovereign Blueprint από τον Μάνο Κεντικελένη.',intro('Captain Collector · Βιβλία','Εκδόσεις και πρακτικοί οδηγοί.')+book()+section('Περιεχόμενα «The Gold Sovereign Blueprint»','Σύμφωνα με τη σελίδα του συγγραφέα στο Gumroad.',grid([card('Αυθεντικότητα','Ενδείξεις παραποίησης'),card('Αποτίμηση','Spot και premium'),card('Σπανιότητα','Στοιχεία κοπής και νομισματοκοπείων'),card('Αποθήκευση','Πρακτική προστασία νομισμάτων'),card('Grading','Πιστοποίηση και επιλογές'),card('Checklist','Θέματα ελληνικής αγοράς και λίστα ελέγχου')]))+'<p class="note">Η αγορά και η παράδοση γίνονται στο Gumroad. Δεν αποτελεί πιστοποίηση αντικειμένου ή εγγύηση απόδοσης. Θα χρησιμοποιηθεί το αυθεντικό εξώφυλλο αφού δοθεί το αρχείο.</p>')
page('/community/','Κοινότητα','Επίσημα κοινωνικά κανάλια Captain Collector.',intro('Η κοινότητά μας','Facebook, TikTok και Instagram — με τους επίσημους συνδέσμους.')+socials()+section('Show & Tell','Συμμετοχή στην ομάδα του Facebook.',card('Το πρώτο αντικείμενο της συλλογής σου','Μοιράσου την ιστορία του και απόφυγε την κοινοποίηση ευαίσθητων στοιχείων.',link(SOCIAL[0][2],'Στην ομάδα',True,True)))+'<p class="note">Δεν γίνεται εισαγωγή αναρτήσεων ή αυτόματη αποστολή δεδομένων προς τα κοινωνικά δίκτυα.</p>')
page('/marketplace/','Marketplace','Σχέδιο ασφαλέστερων συλλεκτικών συναλλαγών.',intro('Verified Marketplace','Σχεδιαζόμενη αγορά. Η πραγματική πώληση και πληρωμή δεν είναι ακόμη διαθέσιμες.')+grid([card('Trust Passport','Ταυτότητα πωλητή, ιδιότητα εμπόρου και γνησιότητα αντικειμένου ως διαφορετικά στοιχεία.'),card('Vault-to-Market','Δημιουργία αγγελίας από το vault, προσφορές και μηνύματα στην επόμενη φάση.'),card('Διαφανείς πωλήσεις','Τελική τιμή, προμήθειες, αποστολή και διαδικασία επίλυσης διαφορών πριν από ενεργοποίηση.')])+link('/blog/safe-trading/','Οδηγός ασφαλών αγορών',True))
page('/pricing/','Συνδρομές','Προτεινόμενες τιμές CoinVault.',intro('Συνδρομές Profit First','Προτεινόμενα πλάνα. Η αγορά συνδρομής δεν είναι ακόμη διαθέσιμη.')+'<div class="notice"><strong>Discovery Pass: 7 ημέρες · 3 credits.</strong> Στόχος εξωτερικού AI κόστους έως €0,03 όταν χρηματοδοτηθεί. Εδώ λειτουργεί μόνο το δωρεάν τοπικό Vault.</div><div class="grid plans">'+''.join('<article class="card"><h2>'+n+'</h2><p class="price">€'+m+' / μήνα</p><p>€'+y+' / έτος</p><strong>'+str(c)+' credits / μήνα</strong><p>'+d+'</p></article>' for n,m,y,c,d in PLANS)+'</div>'+link('/app/','Άνοιγμα δωρεάν τοπικής έκδοσης',True))
page('/privacy/','Ιδιωτικότητα και περιορισμοί','Περιορισμοί της τοπικής δοκιμαστικής έκδοσης.',intro('Ιδιωτικότητα & περιορισμοί','Ενημέρωση alpha, όχι τελική πολιτική για εμπορική υπηρεσία.')+'<article class="reading"><h2>Τοπικά δεδομένα</h2><p>Το Vault αποθηκεύει δεδομένα στην τοπική αποθήκευση του browser. Δεν υπάρχει λογαριασμός ή συγχρονισμός. Άλλοι με πρόσβαση στη συσκευή ή στο ίδιο προφίλ browser ενδέχεται να έχουν πρόσβαση. Μη χρησιμοποιείς στοιχεία ταυτότητας ή ευαίσθητα δεδομένα.</p><h2>Εξωτερικοί σύνδεσμοι</h2><p>Οι υπηρεσίες Facebook, TikTok, Instagram και Gumroad ανοίγουν με επιλογή σου. Εφαρμόζονται οι δικοί τους όροι. Δεν υπάρχουν ενσωματωμένοι trackers.</p><h2>Εξαγωγή και διαγραφή</h2><p>Από το Vault μπορείς να κάνεις εξαγωγή JSON και διαγραφή του τοπικού inventory. Η διαγραφή δεν αφαιρεί τυχόν αντίγραφα που έχεις ήδη εξαγάγει.</p><h2>Επόμενο στάδιο</h2><p>Πριν από login, online αποθήκευση, εμπορική χρήση και payments απαιτείται πλήρης νομική και τεχνική επιβεβαίωση.</p></article>',noindex=True)
app='''<div class="intro"><span class="kicker">Τοπική εφαρμογή · Alpha</span><h1>Η συλλογή μου</h1><p>Πραγματική καταχώριση και υπολογισμοί στη συσκευή. Χωρίς λογαριασμό ή συγχρονισμό. Μη χρησιμοποιείς ευαίσθητα στοιχεία.</p></div><div class="stats"><div><span>Καταχωρίσεις</span><strong id="count">0</strong></div><div><span>Κόστος αγοράς</span><strong id="cost">€0,00</strong></div><div><span>Ενδεικτική αξία</span><strong id="value">€0,00</strong></div></div>
<div class="two"><section class="card"><h2 id="form-heading">Νέο αντικείμενο</h2><form id="item-form"><label>Όνομα<input name="name" maxlength="120" required></label><label>Κατηγορία<select name="category"><option>Νομίσματα</option><option>Χαρτονομίσματα</option><option>Γραμματόσημα</option><option>Κάρτες TCG</option><option>Μετάλλια</option><option>Καρτ ποστάλ</option><option>Ρολόγια</option><option>Άλλα</option></select></label><div class="two"><label>Κόστος αγοράς (€)<input type="number" name="cost" required min="0" max="100000000" step="0.01" value="0"></label><label>Εκτίμηση (€)<input type="number" name="value" required min="0" max="100000000" step="0.01" value="0"></label></div><label>Σημειώσεις / δική σου πηγή αξίας<textarea name="notes" maxlength="1000" rows="3"></textarea></label><div class="actions"><button type="submit" class="primary">Αποθήκευση</button><button type="button" id="cancel-edit" hidden>Ακύρωση</button></div></form></section>
<section class="card"><h2>Υπολογιστής πώλησης</h2><label>Τιμή πώλησης (€)<input id="sale" type="number" min="0" max="100000000" step="0.01" value="120"></label><label>Κόστος αγοράς (€)<input id="buy" type="number" min="0" max="100000000" step="0.01" value="85"></label><label>Προμήθεια (%)<input id="fee" type="number" min="0" max="100" step="0.01" value="4"></label><label>Άλλα έξοδα (€)<input id="other" type="number" min="0" max="100000000" step="0.01" value="5"></label><p>Ενδεικτικό καθαρό αποτέλεσμα πριν φόρους</p><strong id="profit" class="price">—</strong><p class="muted">Χειροκίνητα δεδομένα. Όχι αυτόματη εκτίμηση.</p></section></div>
<section class="section"><h2>Inventory</h2><label for="filter">Αναζήτηση</label><input id="filter" type="search" placeholder="Όνομα ή κατηγορία"><div id="items" class="grid" aria-live="polite"></div><div class="actions"><button id="export" type="button">Εξαγωγή JSON</button><label class="button file-label">Εισαγωγή JSON<input id="import" type="file" accept=".json,application/json"></label><button id="clear" type="button" class="danger">Διαγραφή τοπικών δεδομένων</button></div><p id="status" role="status" class="note"></p></section>'''
page('/app/','Collection Vault','Τοπική διαχείριση συλλογών και υπολογιστές.',app,'<script type="module" src="/assets/vault.js"></script>',True)
manifest={"name":"CoinVault Intelligence Alpha","short_name":"CoinVault","start_url":"/app/","scope":"/","display":"standalone","background_color":"#f5f4ed","theme_color":"#153a2c","icons":[{"src":"/assets/icon-192.png","sizes":"192x192","type":"image/png"},{"src":"/assets/icon-512.png","sizes":"512x512","type":"image/png"}]}
(OUT/'manifest.webmanifest').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
(OUT/'robots.txt').write_text('User-agent: *\nDisallow: /\n')
pages=sorted('/'+str(p.relative_to(OUT)).replace('index.html','') for p in OUT.rglob('index.html'))
# Precache only our public routes and necessary assets; no user data or third-party requests.
required=pages+['/assets/style.css','/assets/site.js','/assets/vault.js','/assets/model.mjs','/assets/icon-192.png','/assets/icon-512.png','/manifest.webmanifest']
sw="""const CACHE='coinvault-alpha-__REV__';
const FILES=__FILES__;
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('coinvault-alpha-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const u=new URL(event.request.url);if(event.request.method!=='GET'||u.origin!==self.location.origin||!FILES.includes(u.pathname))return;event.respondWith(fetch(event.request).catch(()=>caches.match(u.pathname).then(r=>r||new Response('Offline',{status:503}))));});
"""
digest=hashlib.sha256()
for name in required:
    path=OUT/name.lstrip('/')
    if path.is_dir(): path=path/'index.html'
    digest.update(name.encode()); digest.update(path.read_bytes())
(OUT/'sw.js').write_text(sw.replace('__FILES__',json.dumps(required)).replace('__REV__',digest.hexdigest()[:16]))
print(f'Built {len(pages)} static pages into public/')
