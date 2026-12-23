"""Body of the home page. build.py supplies the shared pieces (links, cards, social channels)."""
from html import escape

def t(el,en,tag='span',attrs=''):
    """Greek text with its English version; site.js swaps them."""
    return f'<{tag}{attrs} data-en="{escape(en,quote=True)}">{escape(el)}</{tag}>'

PLAN_EN=['An organised collection and basic estimates.','Comparisons and more tools.','Analyses with sources.','Tools for professional dealers.']
# Photo storage of each plan. The server enforces the same numbers (media.entitlements).
SPACE={'Starter':'100 MB','Collector':'500 MB','Intelligence':'2 GB','Dealer':'5 GB'}
ART='/assets/home/'

def slot(i,c):
    f,el,en,text,text_en=(c['image'],c['slot_el'],c['slot_en'],c['record_el'],c['record_en'])
    return (f'<button type="button" class="slot" aria-pressed="{str(i==0).lower()}" data-img="{ART+f}" data-name="{escape(el)}" data-name-en="{escape(en)}" '
            f'data-text="{escape(text)}" data-text-en="{escape(text_en)}"><img src="{ART+f}" alt="">{t(el,en)}</button>')

def row(el,en,desc,desc_en,available):
    tag=t('Διαθέσιμο','Available',attrs=' class="tag now"') if available else t('Σύντομα','Soon',attrs=' class="tag"')
    return '<li>'+t(el,en,'h3')+t(desc,desc_en,'p')+tag+'</li>'

def body(cloud,signup_open,plans,categories,book_url,link,grid,journal,socials):
    items=categories
    soon=t('Σύντομα','Soon',attrs=' class="tag"')
    signup=('<a class="btn" href="/account/">'+(t('Δωρεάν εγγραφή','Free sign-up') if signup_open else t('Σύνδεση μελών','Member sign-in'))+'</a>' if cloud else
            t('Δωρεάν εγγραφή (σύντομα)','Free sign-up (soon)','button',' type="button" class="btn" id="signup"')+
            t('Η δωρεάν εγγραφή δεν έχει ανοίξει ακόμα. Μέχρι τότε κρατάς τη συλλογή στη συσκευή σου.',
              'Free sign-up is not open yet. Until then your collection stays on your device.','p',' class="note" role="status" id="soon" hidden'))
    hero=('<section class="hero"><div class="w"><div class="cols"><div>'
        +t('Κάθε αντικείμενο της συλλογής σου, σε μία θέση','Every piece of your collection, in one place','h1')
        +t('Νομίσματα, χαρτονομίσματα, γραμματόσημα, κάρτες, μετάλλια, ρολόγια, μπάρες πολύτιμων μετάλλων, πένες, ορυκτά, πολύτιμοι λίθοι και καρτ ποστάλ. Για αρχάριους, έμπειρους συλλέκτες, επενδυτές και εμπόρους.',
           'Coins, banknotes, stamps, cards, medals, watches, precious metal bars, pens, minerals, gemstones and postcards. For beginners, experienced collectors, investors and dealers.','p')
        +'<a class="btn main" href="/app/">'+t('Ξεκίνα τη συλλογή σου','Start your collection')+'</a>'+signup
        +'</div><div class="tray" role="group" aria-label="Είδη συλλεκτισμού" data-en-aria-label="Kinds of collectibles">'+''.join(slot(i,x) for i,x in enumerate(items))+'</div>'
        +f'<div class="caption" aria-live="polite"><img id="cp" src="{ART}coin.webp" alt=""><div><strong id="cn">{items[0]["slot_el"]}</strong><span id="ct">{items[0]["record_el"]}</span>'
        +t('Ενδεικτική εικόνα','Illustrative image','small')+'</div></div></div></div></section>')
    features=('<section><div class="w">'+t('Τι κάνεις σήμερα και τι έρχεται','What works today and what is coming','h2')+'<ul class="rows">'
        +row('Διαχείριση συλλογής','Collection management','Καταγράφεις αντικείμενα, κόστος αγοράς και τη δική σου εκτίμηση.','Record items, purchase cost and your own estimate.',True)
        +row('Συγχρονισμός συσκευών','Device sync','Η ίδια συλλογή στο κινητό, στο tablet και στον υπολογιστή.','The same collection on phone, tablet and computer.',cloud)
        +row('Εγκυκλοπαίδεια και blog','Encyclopedia and blog','Δωρεάν γνώση, χωρίς συνδρομή, στα ελληνικά και στα αγγλικά.','Free knowledge, no subscription, in Greek and English.',True)
        +'</ul></div></section>')
    tools=''.join('<li><img src="'+ART+f+'.svg" alt="">'+t(h,h_en,'h3')+t(d,d_en,'p')+'</li>' for f,h,h_en,d,d_en in [
        ('identify','Αναγνώριση','Identification','Φωτογραφίζεις και παίρνεις πρόταση για το τι είναι το αντικείμενο. Η πρόταση δεν πιστοποιεί γνησιότητα.','Take a photo and get a suggestion of what the item is. A suggestion does not certify authenticity.'),
        ('estimate','Εκτίμηση','Estimate','Συγκρίσεις με πραγματικές πωλήσεις, με πηγή και ημερομηνία για κάθε τιμή.','Comparisons with real sales, with a source and date for every price.'),
        ('value','Αποτίμηση συλλογής','Collection valuation','Σύνολο κόστους και εκτιμώμενης αξίας, με ένδειξη για το πόσο σίγουρη είναι κάθε τιμή.','Total cost and estimated value, showing how certain each figure is.')])
    ai=('<section class="band"><div class="w">'+t('Εργαλεία τεχνητής νοημοσύνης','Artificial intelligence tools','h2')+'<p>'+soon+'</p><p>'+t('Σχεδιάζονται για τις κατηγορίες: ','Planned for the categories: ')+', '.join(t(c['el'],c['en']) for c in categories)+'</p><ol class="flow">'+tools+'</ol></div></section>')
    checks=''.join('<li>'+t(a,b,'b')+t('χωριστός έλεγχος','separate check','i')+'</li>' for a,b in [
        ('Ταυτότητα πωλητή','Seller identity'),('Κατοχή του αντικειμένου','Possession of the item'),('Γνησιότητα','Authenticity')])
    market=('<section class="velvet"><div class="w two"><div>'+t('Marketplace με επαληθευμένους πωλητές','A marketplace with verified sellers','h2')+'<p>'+soon+'</p>'
        +t('Αγγελίες απευθείας από τη συλλογή σου, προσφορές και μηνύματα ανάμεσα σε μέλη. Η ταυτότητα του πωλητή και η γνησιότητα του αντικειμένου θα ελέγχονται χωριστά. Σήμερα δεν γίνονται αγοραπωλησίες.',
           'Listings straight from your collection, offers and messages between members. Seller identity and item authenticity will be checked separately. No buying or selling takes place today.','p')
        +'<a class="btn" href="/marketplace/">'+t('Δες το σχέδιο','See the plan')+'</a></div>'
        +f'<figure class="listing"><img src="{ART}coin.webp" alt=""><ul>'+checks+'</ul>'
        +t('Παράδειγμα αγγελίας με ενδεικτική εικόνα. Το αντικείμενο δεν πωλείται.','Example listing with an illustrative image. The item is not for sale.','figcaption')+'</figure></div></section>')
    cards=''.join(f'<li><h3>{n}</h3><p class="price">€{m}<small> '+t('τον μήνα','a month')+f'</small></p><p>€{y} '+t('τον χρόνο','a year')+f'</p><p>{c} credits '+t('τον μήνα','a month')+'</p><p>'+SPACE[n]+' '+t('για φωτογραφίες','for photos')+'</p>'+t(d+'.',d_en,'p')+'</li>'
        for (n,m,y,c,d),d_en in zip(plans,PLAN_EN))
    pricing=('<section><div class="w">'+t('Συνδρομές','Plans','h2')
        +t('Προτεινόμενες τιμές. Η αγορά δεν έχει ανοίξει και δεν γίνεται καμία χρέωση. Σχεδιάζουμε και Discovery Pass: 7 ημέρες με 3 credits και 25 MB για φωτογραφίες.',
           'Proposed prices. Purchasing is not open and nothing is charged. A Discovery Pass is also planned: 7 days with 3 credits and 25 MB for photos.','p')
        +'<ul class="plans">'+cards+'</ul></div></section>')
    chips=''.join(t(a,b,'li') for a,b in [('Αυθεντικότητα','Authenticity'),('Αποτίμηση','Valuation'),('Σπανιότητα','Rarity'),('Αποθήκευση','Storage'),('Grading','Grading'),('Checklist','Checklist')])
    book=(f'<section class="band"><div class="w bookrow"><img src="{ART}book.webp" alt="Εξώφυλλο του βιβλίου The Gold Sovereign Blueprint" data-en-alt="Cover of the book The Gold Sovereign Blueprint"><div><h2>The Gold Sovereign Blueprint</h2>'
        +t('Ο οδηγός του Captain Collector, του Μάνου Κεντικελένη, για τις χρυσές λίρες.','The guide to gold sovereigns by Manos Kentikelenis, Captain Collector.','p')
        +'<ul class="chips">'+chips+'</ul>'+t('Από €1,99. Η ισχύουσα τιμή εμφανίζεται στο Gumroad.','From €1.99. The current price is shown on Gumroad.','p')
        +link(book_url,('Αγορά μέσω Gumroad','Buy on Gumroad'),True,True)+'</div></div></section>')
    news=('<section><div class="w"><h2>CollectVista 360 Journal</h2>'+grid(journal)+'<p><a class="btn" href="/knowledge/">'+t('Άνοιξε την εγκυκλοπαίδεια','Open the encyclopedia')+'</a></p></div></section>')
    community=('<section class="band"><div class="w">'+t('Η κοινότητα Captain Collector','The Captain Collector community','h2')
        +t('Μοιράσου την ιστορία ενός αντικειμένου και ρώτησε άλλους συλλέκτες.','Share the story of a piece and ask other collectors.','p')+socials+'</div></section>')
    return hero+features+ai+market+pricing+book+news+community
