# Αναφορά Phase 0 και Phase 1 (22/12/2026)

## Phase 0: τι βρέθηκε
- Το `Coin-Vault-Intelligence-360` είχε μόνο ένα README δύο γραμμών και το ZIP του V6.0 starter. Δεν είχε εφαρμογή.
- Το `CoinVault-Intelligence.` έχει μόνο το `CoinVault_Master_Pack.zip` (V3.0, 19/12). Το V3 γράφει ότι είναι «specification and executable reference pack, not a deployed app». Δεν άλλαξε τίποτα εκεί.
- Άρα εγκαταστάθηκε το V6 starter όπως είναι. Το ZIP παραμένει στη ρίζα.
- Σημείο επαναφοράς: commit `064a7c0` (είναι και η κορυφή του `main`).

## Διαφορές V3 και V6 που πρέπει να αποφασίσει ο ιδιοκτήτης
| Θέμα | V3 | V6 |
|---|---|---|
| Ονόματα πλάνων | Free, Collector 2,99, Advanced 4,99, Pro 8,99, Dealer 19,99 | Starter 2,99, Collector 4,99, Intelligence 8,99, Dealer 19,99 |
| Δωρεάν πλάνο | Ναι, 50 αντικείμενα | Δεν αναφέρεται. Το τοπικό Vault δέχεται 1.000 |
| Credit packs, founders | Ορίζονται στο `config/plans.json` | Δεν αναφέρονται |
| Τεχνολογία | TypeScript, React/Vite, Cloudflare Workers, Supabase | Στατικό HTML, JavaScript, build σε Python |
| Περιεχόμενο πρώτου MVP | TrueBid (μέγιστη προσφορά σε δημοπρασία), τιμές μετάλλων, P&L, checklist κενών, CSV, φωτογραφίες, EN και EL | Τοπικό Vault, υπολογιστής πώλησης, JSON, μόνο EL |
| Λίστα λειτουργιών | 162 απαιτήσεις σε `config/features.csv` | Πίνακας module στο `V6-SCOPE-AND-GATES.md` |

Η έρευνα ανταγωνισμού V6 είναι σύνδεσμος σε ChatGPT library. Δεν μπόρεσα να την διαβάσω.

## Phase 1: αλλαγές
1. **Απώλεια δεδομένων με δύο καρτέλες.** Η δεύτερη καρτέλα έγραφε το παλιό της αντίγραφο πάνω στις εγγραφές της πρώτης. Τώρα κάθε καρτέλα ξαναδιαβάζει όταν άλλη γράφει (`public/assets/vault.js`).
2. **Αντίθεση χρώματος.** Οι μικρές χρυσές επικεφαλίδες στο φωτεινό θέμα είχαν 4,38:1. Τώρα περνούν το 4,5:1 (`public/assets/style.css`).
3. Νέα browser tests στο `tests/e2e/phase1.test.mjs`.

Το `scripts/build.py` δεν άλλαξε. Το `public/sw.js` άλλαξε μόνο στον αριθμό έκδοσης της cache.

## Automated αποτελέσματα
| Εντολή | Αποτέλεσμα |
|---|---|
| `python3 scripts/build.py` | 13 σελίδες |
| `npm test` | 5/5 |
| `python3 -m unittest discover -s tests -p 'test_*.py'` | 3/3 |
| `node --test tests/e2e/phase1.test.mjs` | 20/20 (Chromium) |

Τα browser tests απαιτούν Playwright εγκατεστημένο έξω από το project. Δεν μπήκε εξάρτηση στο `package.json`.

## Δεν δοκιμάστηκαν
- Πραγματικό iPad και Safari (WebKit). Τα μεγέθη «iPad» στα tests είναι Chromium με τις ίδιες διαστάσεις.
- Πραγματικό Android. Το «Pixel 7» είναι emulation.
- Εγκατάσταση PWA στην αρχική οθόνη.
- Αν ανοίγουν οι εξωτερικοί σύνδεσμοι. Ελέγχθηκε μόνο ότι το κείμενο κάθε URL είναι ακριβές.
- Screen reader. Ελέγχθηκε μόνο ότι κάθε control έχει όνομα.

## Δοκιμαστικό deployment (22/12/2026)
- Διεύθυνση: https://coin-vault-intelligence-360.mkentik.workers.dev (δημόσια, μόνο static assets, από τον `main`, commit `e173fb0`).
- Τα 22 αρχεία είναι ίδια με το `public/` και τα security headers εφαρμόζονται.
- 20/20 browser tests (Chromium) πάνω στη ζωντανή διεύθυνση: τα 19 της λίστας χωρίς το τοπικό update test και ένα offline test. Το update μιας νέας έκδοσης δοκιμάστηκε μόνο τοπικά.

## Γνωστοί περιορισμοί (δεν διορθώθηκαν)
- Η αποθήκευση αντικειμένου θέλει HTTPS ή localhost, γιατί χρησιμοποιεί `crypto.randomUUID`.
- Τα χρώματα χρησιμοποιούν `light-dark()`, που θέλει Safari 17.5 ή νεότερο.
- Offline, η διεύθυνση `/app` χωρίς τελική κάθετο δεν ανοίγει.
- Αν ο host βάλει μεγάλη διάρκεια HTTP cache, το update του service worker θα κρατήσει παλιά αρχεία.
- Με χαλασμένα αποθηκευμένα δεδομένα, η Εξαγωγή δίνει κενό αρχείο και η Εισαγωγή λέει ότι αντικαθιστά «0 εγγραφές».
- Αν δύο καρτέλες επεξεργαστούν το ίδιο αντικείμενο, ισχύει η τελευταία αποθήκευση.
- Τα κουμπιά «Επεξεργασία» και «Διαγραφή» δεν περιέχουν το όνομα του αντικειμένου.

## Κόστος
€0. Δεν ενεργοποιήθηκε AI, πληρωμή, hosting ή άλλη χρεώσιμη υπηρεσία.

## Επόμενο βήμα
Το Phase 2 παραμένει κλειδωμένο μέχρι την έγκριση του ιδιοκτήτη. Πριν από αυτό πρέπει να δοκιμαστεί το Phase 1 σε iPad με προσωρινή HTTPS διεύθυνση.
