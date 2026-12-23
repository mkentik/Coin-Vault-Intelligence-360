"""DRAFTS of the terms of use and the privacy policy, in Greek and English.
They bind nobody until a lawyer has checked them and the owner has filled in every [bracket].
While DRAFT is True, build.py refuses to open registration on a real server."""
DRAFT=True
TERMS_VERSION='terms-draft-1'
BANNER=('Σχέδιο. Δεν ισχύει ακόμα. Πρέπει πρώτα να το ελέγξει δικηγόρος και να συμπληρωθούν όσα είναι μέσα σε αγκύλες.',
        'Draft. Not in force yet. A lawyer must check it first and everything in brackets must be filled in.')

def terms(ai,market,media=False):
    return [
    (('Ποιος παρέχει την υπηρεσία','Who provides the service'),[
        ('[Ονοματεπώνυμο ή επωνυμία, διεύθυνση, ΑΦΜ, email επικοινωνίας].','[Name or company name, address, tax number, contact email].')]),
    (('Τι κάνει το CollectVista 360','What CollectVista 360 does'),[
        ('Καταγράφεις τη συλλογή σου, τη συγχρονίζεις στις συσκευές σου και υπολογίζεις εκτίμηση από πωλήσεις που γράφεις εσύ.','You record your collection, sync it across your devices and calculate an estimate from sales that you type.'),
        ('Η υπηρεσία είναι δοκιμαστική και δωρεάν. Δεν πουλάμε συνδρομές και δεν χρεώνουμε κάρτες.','The service is a free test. We sell no subscriptions and charge no cards.')]
        +([('Τα εργαλεία AI είναι προσομοίωση. Δεν αναγνωρίζουν και δεν αξιολογούν αντικείμενα.','The AI tools are a simulation. They do not identify or assess items.')] if ai else [])),
    (('Ποιος ανοίγει λογαριασμό','Who can open an account'),[
        ('Πρέπει να είσαι τουλάχιστον 18 ετών. Δίνεις δικό σου email και φυλάς τον κωδικό σου. Κάθε άτομο έχει έναν λογαριασμό.','You must be at least 18. You give your own email and keep your password safe. One account per person.')]),
    (('Τι δεν επιτρέπεται','What is not allowed'),[
        ('Δεν επιτρέπεται να καταχωρείς κλεμμένα ή παράνομα αντικείμενα, στοιχεία άλλων προσώπων χωρίς άδεια, ψευδή στοιχεία ή κακόβουλο λογισμικό. Δεν επιτρέπεται να δοκιμάζεις να δεις δεδομένα άλλων μελών ή να παρακάμπτεις τα όρια της υπηρεσίας.','You may not record stolen or illegal items, details of other people without permission, false information or malicious software. You may not try to see the data of other members or get around the limits of the service.')]),
    ]+([(('Δοκιμαστικό marketplace','Marketplace test'),[
        ('Όλες οι αγγελίες είναι δοκιμαστικές. Δεν γίνονται πωλήσεις, πληρωμές ή αποστολές.','All listings are tests. There are no sales, payments or shipments.'),
        ('Για αρχαία και πολιτιστικά αντικείμενα ο διαχειριστής ζητά έγγραφα. Η έγκριση μιας αγγελίας δεν αποδεικνύει ότι το αντικείμενο είναι γνήσιο ή νόμιμο.','For antiquities and cultural objects the administrator asks for documents. Approval of a listing does not prove that the item is authentic or lawful.')])] if market else [])+[
    (('Η εκτίμηση δεν είναι πραγματογνωμοσύνη','An estimate is not an expert appraisal'),[
        ('Η εκτίμηση βασίζεται σε τιμές που γράφεις εσύ. Δεν πιστοποιεί γνησιότητα, κατάσταση ή αξία. Μην τη χρησιμοποιείς μόνη της για αγορά, πώληση, ασφάλιση ή φορολογική δήλωση.','The estimate uses prices that you type. It does not certify authenticity, condition or value. Do not rely on it alone to buy, sell, insure or file taxes.')]),
    (('Τα δεδομένα σου','Your data'),[
        ('Η συλλογή που γράφεις είναι δική σου. Μας επιτρέπεις μόνο να την αποθηκεύουμε και να σου την εμφανίζουμε. Κράτα και δικό σου αντίγραφο με την «Εξαγωγή».','The collection you type is yours. You only allow us to store it and show it to you. Keep your own copy too, with "Export".')]
        +([('Φωτογραφίες: ανεβάζεις μόνο φωτογραφίες που έχεις δικαίωμα να χρησιμοποιείς. Όταν προσθέτεις φωτογραφία σε αγγελία, μας επιτρέπεις να δείξουμε εκείνο το αντίγραφο στα μέλη. Αν ξεπερνάς το δωρεάν όριο, δεν διαγράφουμε φωτογραφίες. Σταματούν μόνο τα νέα ανεβάσματα.','Photos: upload only photos that you have the right to use. When you add a photo to a listing, you allow us to show that copy to members. If you are above the free limit, we do not delete photos. Only new uploads stop.')] if media else [])),
    (('Διακοπή και διαγραφή','Suspension and deletion'),[
        ('Διαγράφεις τον λογαριασμό σου όποτε θέλεις από τη σελίδα Λογαριασμός.','You can delete your account at any time on the Account page.'),
        ('Αν παραβείς τους όρους, αναστέλλουμε τον λογαριασμό και σου γράφουμε τον λόγο. Μπορείς να ζητήσεις να το ξαναδούμε στο [email επικοινωνίας]. Στην αναστολή έχεις ακόμα εξαγωγή των δεδομένων σου.','If you break the terms, we suspend the account and tell you why. You can ask us to look again at [contact email]. While suspended you can still export your data.'),
        ('Αν σταματήσει η υπηρεσία, θα ειδοποιήσουμε με email τουλάχιστον [30] ημέρες πριν, για να κάνεις εξαγωγή.','If the service ends, we will tell you by email at least [30] days before, so that you can export.')]),
    (('Ευθύνη','Liability'),[
        ('Η δοκιμαστική υπηρεσία έχει διακοπές και λάθη. Δεν περιορίζουμε την ευθύνη μας για δόλο, βαριά αμέλεια ή όπου ο νόμος δεν το επιτρέπει. [Τη διατύπωση τη συμπληρώνει ο δικηγόρος].','The test service has interruptions and errors. We do not limit our liability for intent, gross negligence or where the law does not allow it. [A lawyer completes the wording].')]),
    (('Αλλαγές, δίκαιο και διαφορές','Changes, law and disputes'),[
        ('Για σημαντική αλλαγή των όρων θα σε ειδοποιήσουμε με email και θα ζητήσουμε νέα αποδοχή.','For an important change of the terms we will tell you by email and ask you to agree again.'),
        ('Ισχύει το ελληνικό δίκαιο. Αν είσαι καταναλωτής σε άλλη χώρα της ΕΕ, κρατάς την προστασία της χώρας σου. [Τα αρμόδια δικαστήρια και τον φορέα επίλυσης διαφορών τα συμπληρώνει ο δικηγόρος].','Greek law applies. If you are a consumer in another EU country, you keep the protection of your country. [A lawyer completes the courts and the dispute body].')]),
    ]

def privacy(ai,market,turnstile,media=False):
    return [
    (('Ποιος είναι υπεύθυνος','Who is responsible'),[
        ('[Ονοματεπώνυμο ή επωνυμία, διεύθυνση, email για θέματα δεδομένων].','[Name or company name, address, email for data questions].')]),
    (('Τι αποθηκεύουμε και γιατί','What we store and why'),[
        ('Λογαριασμός: email, κωδικός σε κρυπτογραφική μορφή που δεν διαβάζεται, όνομα εμφάνισης και αποδοχή όρων. Σκοπός: να έχεις λογαριασμό. Νομική βάση: εκτέλεση σύμβασης, άρθρο 6 παρ. 1 στοιχείο β του GDPR.','Account: email, password in a cryptographic form that cannot be read, display name and acceptance of the terms. Purpose: to give you an account. Legal basis: performance of a contract, Article 6(1)(b) GDPR.'),
        ('Συλλογή: αντικείμενα, ποσά, σημειώσεις, στοιχεία κατηγορίας, τιμές σύγκρισης και αποτιμήσεις. Σκοπός: συγχρονισμός και αποτίμηση. Νομική βάση: η συγκατάθεσή σου, άρθρο 6 παρ. 1 στοιχείο α. Την ανακαλείς στη σελίδα Λογαριασμός.','Collection: items, amounts, notes, category details, comparable prices and valuations. Purpose: sync and valuation. Legal basis: your consent, Article 6(1)(a). You withdraw it on the Account page.'),
        ('Ασφάλεια: ιστορικό ενεργειών του διαχειριστή, τεχνικά αρχεία σύνδεσης και κρυπτογραφικό αποτύπωμα της διεύθυνσης δικτύου στην εγγραφή. Σκοπός: προστασία από κατάχρηση. Νομική βάση: έννομο συμφέρον, άρθρο 6 παρ. 1 στοιχείο στ.','Security: a log of administrator actions, technical connection logs and a cryptographic fingerprint of the network address at sign-up. Purpose: protection from abuse. Legal basis: legitimate interest, Article 6(1)(f).'),
        ('Ενημερώσεις με email: μόνο αν το επιλέξεις. Νομική βάση: η συγκατάθεσή σου.','Email updates: only if you choose them. Legal basis: your consent.')]
        +([('Εργαλεία AI: το είδος, το κόστος και η απάντηση του αιτήματος. Δεν αποθηκεύουμε το κείμενο που γράφεις και δεν το στέλνουμε σε εξωτερικό μοντέλο. Νομική βάση: εκτέλεση σύμβασης.','AI tools: the type, cost and answer of the request. We do not store the text you type and we do not send it to an external model. Legal basis: performance of a contract.')] if ai else [])
        +([('Φωτογραφίες: τα αρχεία χωρίς τοποθεσία και στοιχεία κάμερας, τι δείχνουν, το μέγεθος και πόσα ανεβάζεις και κατεβάζεις την ημέρα. Μένουν ιδιωτικές. Εξαίρεση είναι τα χωριστά αντίγραφα που προσθέτεις σε αγγελία: τα βλέπουν ο διαχειριστής και, μετά την έγκριση, τα μέλη. Νομική βάση: η συγκατάθεσή σου.','Photos: the files without location and camera details, what they show, their size and how much you upload and download each day. They stay private. The exception is the separate copies that you add to a listing: the administrator sees them and, after approval, members do. Legal basis: your consent.')] if media else [])
        +([('Δοκιμαστικό marketplace: δημόσιο όνομα, αγγελίες, προσφορές, μηνύματα, αναφορές και έγγραφα αδειών. Τα μέλη βλέπουν το δημόσιο όνομα και τις εγκεκριμένες αγγελίες. Τα έγγραφα τα βλέπει ο διαχειριστής και διαγράφονται μετά την απόφασή του. Νομική βάση: εκτέλεση σύμβασης.','Marketplace test: public name, listings, offers, messages, reports and permit documents. Members see the public name and approved listings. The administrator sees the documents and they are deleted after the decision. Legal basis: performance of a contract.')] if market else [])),
    (('Ποιος τα λαμβάνει','Who receives them'),[
        ('Supabase: βάση δεδομένων και σύνδεση μελών, με αποθήκευση στη Φρανκφούρτη. Cloudflare: φιλοξενία της σελίδας. [Υπηρεσία email: δεν έχει επιλεγεί]. Δεν πουλάμε δεδομένα και δεν έχουμε διαφημίσεις.','Supabase: database and sign-in, stored in Frankfurt. Cloudflare: hosting of the site. [Email service: not chosen yet]. We sell no data and show no ads.')]
        +([('Cloudflare Turnstile: ελέγχει στη σύνδεση και στην εγγραφή αν ο επισκέπτης είναι αυτόματο πρόγραμμα. Λαμβάνει διεύθυνση δικτύου και τεχνικά στοιχεία του browser. Νομική βάση: έννομο συμφέρον.','Cloudflare Turnstile: checks at sign-in and sign-up whether the visitor is an automated program. It receives the network address and technical details of the browser. Legal basis: legitimate interest.')] if turnstile else [])
        +[('Οι πάροχοι έχουν έδρα ή ομάδες εκτός ΕΕ. Η διαβίβαση στηρίζεται σε [τυποποιημένες συμβατικές ρήτρες ή απόφαση επάρκειας, να επιβεβαιωθεί για κάθε πάροχο].','The providers have offices or teams outside the EU. The transfer relies on [standard contractual clauses or an adequacy decision, to be confirmed for each provider].')]),
    (('Πόσο τα κρατάμε','How long we keep them'),[
        ('Όσο έχεις λογαριασμό. Πρόταση: αν δεν συνδεθείς για 24 μήνες, σου γράφουμε. Αν δεν συνδεθείς ούτε τον επόμενο μήνα, διαγράφουμε τον λογαριασμό. [Ο αυτόματος μηχανισμός δεν έχει φτιαχτεί ακόμα].','For as long as you have an account. Proposal: if you do not sign in for 24 months, we write to you. If you do not sign in during the next month, we delete the account. [The automatic mechanism is not built yet].'),
        ('Μετά τη διαγραφή μένουν το ιστορικό ενεργειών με έναν τεχνικό αριθμό και, αν είχες ξεκινήσει την παλιά δοκιμή Discovery Pass, ένα κρυπτογραφικό αποτύπωμα του email. [Χρόνος: να οριστεί].','After deletion the action log remains with a technical number and, if you had started the old Discovery Pass trial, a cryptographic fingerprint of the email. [Time: to be set].')]),
    (('Τα δικαιώματά σου','Your rights'),[
        ('Έχεις δικαίωμα πρόσβασης, διόρθωσης, διαγραφής, περιορισμού, φορητότητας και εναντίωσης. Εξαγωγή, ανάκληση συγκατάθεσης και διαγραφή γίνονται στη σελίδα Λογαριασμός. Για τα υπόλοιπα γράψε στο [email για θέματα δεδομένων]. Απαντάμε μέσα σε έναν μήνα.','You have the right of access, correction, deletion, restriction, portability and objection. Export, withdrawal of consent and deletion are on the Account page. For the rest write to [email for data questions]. We answer within one month.'),
        ('Μπορείς να κάνεις καταγγελία στην Αρχή Προστασίας Δεδομένων Προσωπικού Χαρακτήρα, www.dpa.gr.','You can complain to the Hellenic Data Protection Authority, www.dpa.gr.')]),
    (('Αποθήκευση στη συσκευή','Storage on your device'),[
        ('Η σελίδα δεν χρησιμοποιεί cookies διαφήμισης ή στατιστικών. Κρατά στον browser τη συλλογή, τη σύνδεση, τη γλώσσα και το θέμα, γιατί χωρίς αυτά δεν λειτουργεί.','The site uses no advertising or statistics cookies. It keeps the collection, the sign-in, the language and the theme in the browser, because it does not work without them.')]),
    (('Ηλικία, αποφάσεις και περιστατικά','Age, decisions and incidents'),[
        ('Η υπηρεσία είναι για άτομα από 18 ετών. Δεν παίρνουμε αυτόματες αποφάσεις με νομικές συνέπειες για σένα.','The service is for people aged 18 or over. We make no automated decisions with legal effects on you.'),
        ('Αν υπάρξει παραβίαση δεδομένων με κίνδυνο για τα μέλη, ενημερώνουμε την Αρχή μέσα σε 72 ώρες αφότου τη μάθουμε. Αν ο κίνδυνος είναι υψηλός, ενημερώνουμε και εσένα.','If a data breach puts members at risk, we notify the Authority within 72 hours of learning of it. If the risk is high, we also tell you.')]),
    ]
