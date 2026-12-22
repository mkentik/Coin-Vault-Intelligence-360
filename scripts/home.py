"""Body of the home page. build.py supplies the shared pieces (links, cards, social channels)."""
from html import escape

def t(el,en,tag='span',attrs=''):
    """Greek text with its English version; home.js swaps them."""
    return f'<{tag}{attrs} data-en="{escape(en,quote=True)}">{escape(el)}</{tag}>'

ITEMS=[
 ('coin.webp','Νόμισμα','Coin','Έτος και νομισματοκοπείο, μέταλλο, κατάσταση διατήρησης.','Year and mint, metal, state of preservation.'),
 ('note.webp','Χαρτονόμισμα','Banknote','Έκδοση, σειρά, τσακίσεις και σημάδια χρήσης.','Issue, series, folds and signs of use.'),
 ('stamp.webp','Γραμματόσημο','Stamp','Χώρα, έτος, οδόντωση, κατάσταση της γόμμας.','Country, year, perforation, condition of the gum.'),
 ('card.webp','Συλλεκτική κάρτα','Collectible card','Σειρά, αριθμός κάρτας, γωνίες και επιφάνεια.','Set, card number, corners and surface.'),
 ('medal.webp','Μετάλλιο','Medal','Αφορμή έκδοσης, υλικό, κορδέλα και θήκη.','Occasion of issue, material, ribbon and case.'),
 ('watch.webp','Ρολόι','Watch','Κατασκευαστής, μηχανισμός, ιστορικό συντήρησης.','Maker, movement, service history.'),
 ('bar.webp','Μπάρα χρυσού','Gold bar','Βάρος, καθαρότητα, χυτήριο και σειριακός αριθμός.','Weight, fineness, refiner and serial number.'),
 ('pen.webp','Συλλεκτική πένα','Collectible pen','Κατασκευαστής, υλικά, μύτη, αριθμός έκδοσης και κουτί.','Maker, materials, nib, edition number and box.'),
 ('gem.webp','Ορυκτά & πολύτιμοι λίθοι','Minerals & gemstones','Είδος, βάρος σε καράτια, προέλευση και πιστοποιητικό.','Species, carat weight, origin and certificate.')]
PLAN_EN=['An organised collection and basic estimates.','Comparisons and more tools.','Analyses with sources.','Tools for professional dealers.']
ART='/assets/home/'

def slot(i,item):
    f,el,en,text,text_en=item
    return (f'<button type="button" class="slot" aria-pressed="{str(i==0).lower()}" data-img="{ART+f}" data-name="{el}" data-name-en="{en}" '
            f'data-text="{text}" data-text-en="{text_en}"><img src="{ART+f}" alt="">{t(el,en)}</button>')

def row(el,en,desc,desc_en,available):
    tag=t('Διαθέσιμο','Available',attrs=' class="tag now"') if available else t('Σύντομα','Soon',attrs=' class="tag"')
    return '<li>'+t(el,en,'h3')+t(desc,desc_en,'p')+tag+'</li>'

def body(cloud,plans,book_url,link,grid,journal,socials):
    soon=t('Σύντομα','Soon',attrs=' class="tag"')
    signup=('<a class="btn" href="/account/">'+t('Δωρεάν εγγραφή','Free sign-up')+'</a>' if cloud else
            t('Δωρεάν εγγραφή (σύντομα)','Free sign-up (soon)','button',' type="button" class="btn" id="signup"')+
            t('Η δωρεάν εγγραφή δεν έχει ανοίξει ακόμα. Μέχρι τότε κρατάς τη συλλογή στη συσκευή σου.',
              'Free sign-up is not open yet. Until then your collection stays on your device.','p',' class="note" role="status" id="soon" hidden'))
    hero=('<section class="hero"><div class="w"><div class="switches"><button type="button" id="lang">English</button><button type="button" id="theme">Σκούρο θέμα</button></div><div class="cols"><div>'
        +t('Κάθε αντικείμενο της συλλογής σου, σε μία θέση','Every piece of your collection, in one place','h1')
        +t('Νομίσματα, χαρτονομίσματα, γραμματόσημα, κάρτες, μετάλλια, ρολόγια, μπάρες χρυσού, πένες, ορυκτά και πολύτιμοι λίθοι. Για αρχάριους, έμπειρους συλλέκτες, επενδυτές και εμπόρους.',
           'Coins, banknotes, stamps, cards, medals, watches, gold bars, pens, minerals and gemstones. For beginners, experienced collectors, investors and dealers.','p')
        +'<a class="btn main" href="/app/">'+t('Ξεκίνα τη συλλογή σου','Start your collection')+'</a>'+signup
        +'</div><div><div class="tray" role="group" aria-label="Είδη συλλεκτισμού">'+''.join(slot(i,x) for i,x in enumerate(ITEMS))+'</div>'
        +f'<div class="caption" aria-live="polite"><img id="cp" src="{ART}coin.webp" alt=""><strong id="cn">Νόμισμα</strong><span id="ct">{ITEMS[0][3]}</span>'
        +t('Ενδεικτική εικόνα','Illustrative image','small')+'</div></div></div></div></section>')
    features=('<section><div class="w">'+t('Τι κάνεις σήμερα και τι έρχεται','What works today and what is coming','h2')+'<ul class="rows">'
        +row('Διαχείριση συλλογής','Collection management','Καταγράφεις αντικείμενα, κόστος αγοράς και τη δική σου εκτίμηση.','Record items, purchase cost and your own estimate.',True)
        +row('Συγχρονισμός συσκευών','Device sync','Η ίδια συλλογή στο κινητό, στο tablet και στον υπολογιστή.','The same collection on phone, tablet and computer.',cloud)
        +row('Εγκυκλοπαίδεια και blog','Encyclopedia and blog','Δωρεάν γνώση, χωρίς συνδρομή. Τα άρθρα είναι στα ελληνικά.','Free knowledge, no subscription. The articles are in Greek.',True)
        +'</ul></div></section>')
    tools=''.join('<li><img src="'+ART+f+'.svg" alt="">'+t(h,h_en,'h3')+t(d,d_en,'p')+'</li>' for f,h,h_en,d,d_en in [
        ('identify','Αναγνώριση','Identification','Φωτογραφίζεις και παίρνεις πρόταση για το τι είναι το αντικείμενο. Η πρόταση δεν πιστοποιεί γνησιότητα.','Take a photo and get a suggestion of what the item is. A suggestion does not certify authenticity.'),
        ('estimate','Εκτίμηση','Estimate','Συγκρίσεις με πραγματικές πωλήσεις, με πηγή και ημερομηνία για κάθε τιμή.','Comparisons with real sales, with a source and date for every price.'),
        ('value','Αποτίμηση συλλογής','Collection valuation','Σύνολο κόστους και εκτιμώμενης αξίας, με ένδειξη για το πόσο σίγουρη είναι κάθε τιμή.','Total cost and estimated value, showing how certain each figure is.')])
    ai=('<section class="band"><div class="w">'+t('Εργαλεία τεχνητής νοημοσύνης','Artificial intelligence tools','h2')+'<p>'+soon+'</p><ol class="flow">'+tools+'</ol></div></section>')
    checks=''.join('<li>'+t(a,b,'b')+t('χωριστός έλεγχος','separate check','i')+'</li>' for a,b in [
        ('Ταυτότητα πωλητή','Seller identity'),('Κατοχή του αντικειμένου','Possession of the item'),('Γνησιότητα','Authenticity')])
    market=('<section class="velvet"><div class="w two"><div>'+t('Marketplace με επαληθευμένους πωλητές','A marketplace with verified sellers','h2')+'<p>'+soon+'</p>'
        +t('Αγγελίες απευθείας από τη συλλογή σου, προσφορές και μηνύματα ανάμεσα σε μέλη. Η ταυτότητα του πωλητή και η γνησιότητα του αντικειμένου θα ελέγχονται χωριστά. Σήμερα δεν γίνονται αγοραπωλησίες.',
           'Listings straight from your collection, offers and messages between members. Seller identity and item authenticity will be checked separately. No buying or selling takes place today.','p')
        +'<a class="btn" href="/marketplace/">'+t('Δες το σχέδιο','See the plan')+'</a></div>'
        +f'<figure class="listing"><img src="{ART}coin.webp" alt=""><ul>'+checks+'</ul>'
        +t('Παράδειγμα αγγελίας με ενδεικτική εικόνα. Το αντικείμενο δεν πωλείται.','Example listing with an illustrative image. The item is not for sale.','figcaption')+'</figure></div></section>')
    cards=''.join(f'<li><h3>{n}</h3><p class="price">€{m}<small> '+t('τον μήνα','a month')+f'</small></p><p>€{y} '+t('τον χρόνο','a year')+f'</p><p>{c} credits '+t('τον μήνα','a month')+'</p>'+t(d+'.',d_en,'p')+'</li>'
        for (n,m,y,c,d),d_en in zip(plans,PLAN_EN))
    pricing=('<section><div class="w">'+t('Συνδρομές','Plans','h2')
        +t('Προτεινόμενες τιμές. Η αγορά δεν έχει ανοίξει και δεν γίνεται καμία χρέωση. Σχεδιάζουμε και Discovery Pass: 7 ημέρες με 3 credits.',
           'Proposed prices. Purchasing is not open and nothing is charged. A Discovery Pass is also planned: 7 days with 3 credits.','p')
        +'<ul class="plans">'+cards+'</ul></div></section>')
    chips=''.join(t(a,b,'li') for a,b in [('Αυθεντικότητα','Authenticity'),('Αποτίμηση','Valuation'),('Σπανιότητα','Rarity'),('Αποθήκευση','Storage'),('Grading','Grading'),('Checklist','Checklist')])
    book=(f'<section class="band"><div class="w bookrow"><img src="{ART}book.webp" alt="Εξώφυλλο του βιβλίου The Gold Sovereign Blueprint"><div><h2>The Gold Sovereign Blueprint</h2>'
        +t('Ο οδηγός του Captain Collector, του Μάνου Κεντικελένη, για τις χρυσές λίρες.','The guide to gold sovereigns by Manos Kentikelenis, Captain Collector.','p')
        +'<ul class="chips">'+chips+'</ul>'+t('Από €1,99. Η ισχύουσα τιμή εμφανίζεται στο Gumroad.','From €1.99. The current price is shown on Gumroad.','p')
        +link(book_url,'Αγορά μέσω Gumroad',True,True)+'</div></div></section>')
    news=('<section><div class="w"><h2>CoinVault Journal</h2>'+grid(journal)+'<p><a class="btn" href="/knowledge/">'+t('Άνοιξε την εγκυκλοπαίδεια','Open the encyclopedia')+'</a></p></div></section>')
    community=('<section class="band"><div class="w">'+t('Η κοινότητα Captain Collector','The Captain Collector community','h2')
        +t('Μοιράσου την ιστορία ενός αντικειμένου και ρώτησε άλλους συλλέκτες.','Share the story of a piece and ask other collectors.','p')+socials+'</div></section>')
    return hero+features+ai+market+pricing+book+news+community
