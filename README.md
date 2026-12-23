# CollectVista 360
Your World of Collectibles

Formerly CoinVault Intelligence 360. The existing repository, Worker URLs, storage keys, authentication configuration and backup formats retain their legacy technical names for compatibility. No trademark registration is claimed.


---

> **Branch `community-free-stage-a`:** Community Free Edition, Stage A. Ένα δωρεάν δικαίωμα για όλους και τοπική εισαγωγή CSV. Δες `docs/COMMUNITY-FREE-STAGE-A-REPORT.md`.
>
> **Branch `hybrid-storage-engine`:** Hybrid Storage Engine πάνω στο Stage A, μόνο για staging. Δες `docs/HYBRID-STORAGE-REPORT.md`. Δοκιμή φόρτου σε τοπική βάση: `node tests/load/hybrid.mjs 250`.

> **Branch `phase2-auth-vault` (V6.1):** λογαριασμοί και cloud συλλογή με Supabase, σε δοκιμή. Δες `docs/PHASE2-REPORT.md`, `docs/PHASE2-STAGING.md` και `docs/FEATURE-INVENTORY.md`. Το κείμενο παρακάτω περιγράφει το Phase 1.

# CollectVista 360 V6.0 — Phase 1 / Alpha

Browser & PWA first. Ελληνική, responsive ιστοσελίδα, δωρεάν εκπαιδευτικό περιεχόμενο, Captain Collector, βιβλίο και πραγματικό local-only Collection Vault. Δεν είναι ακόμη δημόσια εμπορική υπηρεσία. Δεν περιλαμβάνει backend, online συνδρομές, AI ή ενεργό marketplace.

## Από iPad → private GitHub → Claude Code Cloud

1. Κατέβασε και αποσυμπίεσε το ZIP στα Files.
2. Αν έχεις ήδη CoinVault repo, **μην κάνεις απευθείας αντικατάσταση**. Άνοιξε ξεχωριστό private repository ή νέα branch και κράτησε αντίγραφο της υπάρχουσας έκδοσης. Το ZIP περιλαμβάνει το starter, όχι το υπάρχον project.
3. Ανέβασε τα περιεχόμενα στη ρίζα του νέου private repository (και τους φακέλους). Έλεγξε ότι υπάρχουν README.md, CLAUDE.md, scripts/, tests/, docs/ και public/. Αν η επιλογή Upload files στο iPad δεν διατηρεί τους φακέλους, εισήγαγε πρώτα το ZIP στο περιβάλλον Claude Code και ζήτησε από τον Claude να το αποσυμπιέσει στη νέα branch. Μην ανεβάσεις προσωπικά αντίγραφα ή κλειδιά.
4. Σύνδεσε το repository στο Claude Code Cloud και χρησιμοποίησε το CLAUDE.md ως οδηγό. Η πρώτη εντολή είναι: «Διάβασε README.md, CLAUDE.md και docs/V6-SCOPE-AND-GATES.md. Εκτέλεσε μόνο Phase 0 και Phase 1. Διατήρησε την υπάρχουσα εργασία, έλεγξε τις αλλαγές, κάνε tests και σταμάτησε πριν την ενεργοποίηση πληρωμών, AI ή άλλης χρεώσιμης υπηρεσίας.»
5. Εκτέλεσε:
   ```bash
   python3 scripts/build.py
   npm test
   python3 -m unittest discover -s tests -p 'test_*.py'
   python3 -m http.server 8000 --directory public
   ```
   Απαιτούνται Python 3 και Node.js (δοκιμή σε Node 24), χωρίς εξαρτήσεις npm. Η ανάπτυξη του PWA γίνεται σε localhost ή HTTPS, όχι με απευθείας άνοιγμα ενός HTML στο Files. Χρησιμοποίησε το preview του περιβάλλοντος ή ελεγχόμενο test deployment.

## Δοκιμαστική φιλοξενία (μόνο μετά την επιβεβαίωση του ιδιοκτήτη)

Cloudflare Workers Static Assets: το έτοιμο output είναι `public/` και μπορεί να φιλοξενηθεί ως assets-only Worker. Η τρέχουσα επίσημη τεκμηρίωση της Cloudflare περιλαμβάνει την εντολή `cf deploy ./public` αφού έχει εγκατασταθεί το CLI και γίνει σύνδεση στον λογαριασμό. Δες [οδηγίες CLI](https://developers.cloudflare.com/cf/projects/) και [τιμολόγηση static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/). Στις 22/12/2026 τα αιτήματα που εξυπηρετούν καθαρά static assets αναφέρονται ως δωρεάν και απεριόριστα, υπό τους ισχύοντες περιορισμούς και όρους. Μην επιλέξεις paid plan ή δυναμικό Worker. Χρησιμοποίησε αρχικά τον παρεχόμενο υποτομέα (δεν απαιτείται αγορά domain). Ο πραγματικός λογαριασμός και η επιλεξιμότητα πρέπει να ελεγχθούν πριν από deployment. Δες τους νέους [όρους χρήσης](https://www.cloudflare.com/terms/) πριν από εμπορική λειτουργία. Εφόσον το preview είναι δημόσια προσβάσιμο, να περιέχει μόνο δοκιμαστικά δεδομένα. noindex/robots δεν είναι έλεγχος πρόσβασης. Έλεγξε τα HTTP security headers και τα routes /app/, /blog/ και /knowledge/ στο deploy.

Supabase Free προβλέπεται για Phase 2 (δεν είναι συνδεδεμένο). [Τιμολόγηση](https://supabase.com/pricing), [όροι](https://supabase.com/terms). Στις 22/12/2026: 500 MB database, 1 GB file storage και αδρανές free project μπορεί να παγώσει μετά από μία εβδομάδα. Επαναβεβαίωσε τους όρους, quotas, DPA και απαιτήσεις παραγωγής πριν ενεργοποιηθεί. Μην ενεργοποιείς πληρωμένα add-ons ή fake activity.

## Τι περιλαμβάνει
- 13 σελίδες, με αρχική, εγκυκλοπαίδεια βασικών κατηγοριών, blog τεσσάρων αρχικών άρθρων, βιβλίο, κοινότητα, marketplace preview, τιμές και privacy notice.
- Πραγματικό τοπικό Vault (έως 1.000 εγγραφές), κόστος/χειροκίνητη αξία, εισαγωγή/εξαγωγή JSON και υπολογιστής πώλησης πριν φόρους.
- PWA manifest, offline shell precache, responsive layout και noindex μέχρι έγκριση.
- Σύνδεσμοι προς Facebook, TikTok, Instagram και Gumroad — χωρίς αυτόματη εισαγωγή, διαφημιστικά trackers ή λήψη πληρωμής εντός CollectVista 360.
- Το εξώφυλλο βιβλίου είναι ενδεικτικό πρωτότυπο τυπογραφικό σχέδιο, όχι το πραγματικό εξώφυλλο.

## Περιορισμοί
Αποθήκευση browser χωρίς encryption της εφαρμογής, login, συγχρονισμό ή υπηρεσία backup. Μπορεί να χαθεί αν καθαριστούν τα στοιχεία browser. Μην εισάγεις αληθινά στοιχεία ταυτότητας. Δεν έγιναν tests σε πραγματικό iPad/PWA. Υπάρχουν E2E tests σε Chromium (`node --test tests/e2e/phase1.test.mjs`, απαιτεί Playwright). Αποτελέσματα και περιορισμοί: [docs/PHASE0-1-REPORT.md](docs/PHASE0-1-REPORT.md). Ολοκληρώθηκαν Node tests, HTTP smoke test για 20 routes/assets και static link tests. Έχει γίνει μόνο η Phase 1. Οι τιμές πιστώσεων είναι αρχικές προτάσεις, όχι ενεργές παροχές. Δεν έχει δημοσιευτεί.
