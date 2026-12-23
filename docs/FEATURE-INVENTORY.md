# Απογραφή λειτουργιών (V3 και V6)

Ημερομηνία: 22/12/2026, branch `phase2-auth-vault`. Πηγές: `config/features.csv` του V3 (162 λειτουργίες) και `docs/V6-SCOPE-AND-GATES.md`.
Καμία λειτουργία δεν αφαιρέθηκε. Ό,τι γράφει «Όχι» παραμένει απαίτηση.

## Απαιτήσεις Phase 2

| Απαίτηση | Κατάσταση |
|---|---|
| Σύνδεση με email και κωδικό, αποσύνδεση, αλλαγή κωδικού | Υπάρχει, δοκιμή μόνο τοπικά |
| Δημόσια εγγραφή | Κλειστή (ρύθμιση που πρέπει να γίνει και στο Supabase) |
| Επαναφορά κωδικού με email | Όχι |
| Προφίλ χρήστη | Υπάρχει (όνομα εμφάνισης) |
| Cloud συλλογή, συγχρονισμός, συγκρούσεις, offline | Υπάρχει |
| Μεταφορά τοπικής συλλογής με αντίγραφο ασφαλείας | Υπάρχει |
| Εξαγωγή δεδομένων λογαριασμού, διαγραφή λογαριασμού, συγκατάθεση | Υπάρχει |
| Επαναφορά | Από το cloud σε νέα συσκευή και από JSON συλλογής. Το αρχείο εξαγωγής λογαριασμού δεν εισάγεται ξανά |
| Ρόλος admin με δεύτερο παράγοντα, αναστολή, ιστορικό | Υπάρχει |
| Πλάνα, credit ledger, Discovery Pass 7 ημερών με 3 credits | Κλειστά στο Stage A (migration 11). Μένουν μόνο ως ιστορικό στη βάση |
| Marketplace, πωλητές, προσφορές, μηνύματα, αποτίμηση | Μόνο δομή βάσης, ανενεργή |
| Profit Protection Engine, δρομολόγηση AI, πίνακας κόστους (Phase 3) | Υπάρχει στο staging με προσομοίωση, αποδεκτό 23/12/2026 |

## Ενότητες V6

| Ενότητα | Κατάσταση |
|---|---|
| Δημόσια σελίδα, εγκυκλοπαίδεια, blog, βιβλίο, κοινότητα | Υπάρχει όπως στο Phase 1 |
| Τοπικό Vault, JSON backup, σύνολα, υπολογιστής πώλησης | Υπάρχει όπως στο Phase 1 |
| Cloud Vault και λογαριασμοί | Νέο, σε staging |
| Coin ID, Banknote ID, γραμματόσημα με ειδικά πεδία, αναγνώριση εικόνας | Όχι |
| Παραλλαγές, σπανιότητα, βοηθός grading, γνησιότητα, αποτίμηση, παρακολούθηση τιμών | Όχι |
| Marketplace, Offers, Messages, Trust Passport | Κλειστή δοκιμή στο staging, χωρίς πληρωμές (docs/PHASE5A-REPORT.md) |
| Φωτογραφίες και συγχρονισμός φωτογραφιών | Στο staging, αποδεκτό 23/12/2026 (docs/PHASE5A1-REPORT.md) |
| Ένα δωρεάν δικαίωμα για όλους, κοινός χώρος, χωρίς πακέτα | Stage A, στο staging, αποδεκτό 23/12/2026 (docs/COMMUNITY-FREE-STAGE-A-REPORT.md) |
| Τοπική εισαγωγή CSV/TSV με προεπισκόπηση, εξαγωγή CSV | Stage A, ίδια branch |
| Hybrid Storage Engine: μικρογραφίες στο cloud, κανονικές φωτογραφίες στη συσκευή, όρια 800/900/950 MB | Branch `hybrid-storage-engine`, για staging. Περιμένει αποδοχή (docs/HYBRID-STORAGE-REPORT.md) |
| Συνδρομές με πληρωμή | Όχι. Καταργήθηκαν ως στόχος με την απόφαση Community Free |
| Referrals, τοπικές τιμές, εγγενείς εφαρμογές | Όχι |

## Διαφορές από την αρχιτεκτονική V3

| V3 | Τώρα |
|---|---|
| React και TypeScript, Cloudflare Worker API | Απλή JavaScript, κλήσεις κατευθείαν στο Supabase |
| Σύνδεση με κωδικό μίας χρήσης στο email και CAPTCHA | Email και κωδικός, λογαριασμοί από τον ιδιοκτήτη |
| Όριο 50 αντικειμένων στο δωρεάν πλάνο | Όριο 1000 για όλους (όπως στο Phase 1) |
| Ομάδες (οργανισμοί) και 3 θέσεις στο Dealer | Όχι |
| Φωτογραφίες σε ιδιωτική αποθήκευση | Στο staging, αποδεκτό 23/12/2026 (docs/PHASE5A1-REPORT.md) |
| Αγγλικά και ελληνικά | Μόνο ελληνικά |
| Πλάνα Advanced και Pro | Αντικαταστάθηκαν από τα Starter, Collector, Intelligence, Dealer |

## Οι 162 λειτουργίες του V3

Υπάρχουν 3, μερικώς 6, μόνο δομή βάσης 2, όχι ακόμα 151. Σύνολο 162.

| ID | Ενότητα | Λειτουργία | Φάση V3 | Κατάσταση | Σημείωση |
|---|---|---|---|---|---|
| M01-01 | Collection Manager | inventory CRUD | 1 | Υπάρχει | Προσθήκη, αλλαγή, διαγραφή, αναζήτηση |
| M01-02 | Collection Manager | custom fields | 1 | Όχι |  |
| M01-03 | Collection Manager | CSV import preview | 1 | Όχι |  |
| M01-04 | Collection Manager | duplicate detection | 1 | Όχι |  |
| M01-05 | Collection Manager | CSV export | 1 | Όχι | Υπάρχει εξαγωγή JSON, όχι CSV |
| M01-06 | Collection Manager | photo attachment | 1 | Όχι |  |
| M01-07 | Collection Manager | collection tags | 1 | Όχι |  |
| M01-08 | Collection Manager | offline draft | 1 | Υπάρχει | Αλλαγές χωρίς δίκτυο, συγχρονισμός αργότερα |
| M02-01 | CoinValue AI Pro / TrueValue 360 | evidence entry | 2 | Υπάρχει στο staging | Τιμές με πηγή, ημερομηνία, κατάσταση |
| M02-02 | CoinValue AI Pro / TrueValue 360 | sold vs asking separation | 2 | Υπάρχει στο staging | Χωριστά σύνολα |
| M02-03 | CoinValue AI Pro / TrueValue 360 | grade matching | 2 | Υπάρχει στο staging | Το μέλος δηλώνει ίδια, καλύτερη ή χειρότερη |
| M02-04 | CoinValue AI Pro / TrueValue 360 | hammer/total normalization | 2 | Υπάρχει στο staging | Προμήθεια αγοραστή και ισοτιμία |
| M02-05 | CoinValue AI Pro / TrueValue 360 | range calculation | 2 | Υπάρχει στο staging | Από 3 πωλήσεις και πάνω |
| M02-06 | CoinValue AI Pro / TrueValue 360 | confidence tier | 2 | Υπάρχει στο staging | Χαμηλή, μέτρια, υψηλή |
| M02-07 | CoinValue AI Pro / TrueValue 360 | seven value types | 2 | Όχι |  |
| M02-08 | CoinValue AI Pro / TrueValue 360 | source lineage | 2 | Υπάρχει στο staging | Πηγή και σύνδεσμος ανά τιμή. Μητρώο πηγών |
| M02-09 | CoinValue AI Pro / TrueValue 360 | staleness warning | 2 | Υπάρχει στο staging | 12 μήνες |
| M02-10 | CoinValue AI Pro / TrueValue 360 | valuation revision | 2 | Υπάρχει στο staging | Με τις τιμές κάθε αποτίμησης |
| M03-01 | CoinLiquidity Index | sale frequency | 4 | Όχι |  |
| M03-02 | CoinLiquidity Index | time-to-sale inputs | 4 | Όχι |  |
| M03-03 | CoinLiquidity Index | unsold outcome capture | 4 | Όχι |  |
| M03-04 | CoinLiquidity Index | sample threshold | 4 | Όχι |  |
| M03-05 | CoinLiquidity Index | liquidity bands | 4 | Όχι |  |
| M03-06 | CoinLiquidity Index | coverage warning | 4 | Όχι |  |
| M04-01 | CoinPremium Analytics | fine metal weight | 1 | Όχι |  |
| M04-02 | CoinPremium Analytics | spot timestamp | 1 | Όχι |  |
| M04-03 | CoinPremium Analytics | premium percent | 1 | Όχι |  |
| M04-04 | CoinPremium Analytics | premium history | 1 | Όχι |  |
| M04-05 | CoinPremium Analytics | melt vs collectible comparison | 1 | Όχι |  |
| M05-01 | Collection Liquidation Planner | cash target | 4 | Όχι |  |
| M05-02 | Collection Liquidation Planner | sale priority | 4 | Όχι |  |
| M05-03 | Collection Liquidation Planner | net proceeds constraints | 4 | Όχι |  |
| M05-04 | Collection Liquidation Planner | scenario comparison | 4 | Όχι |  |
| M05-05 | Collection Liquidation Planner | retain sentimental items | 4 | Όχι |  |
| M05-06 | Collection Liquidation Planner | export plan | 4 | Όχι |  |
| M06-01 | AuctionSniper Intelligence | manual watchlist | 2 | Όχι |  |
| M06-02 | AuctionSniper Intelligence | authorized feed adapter | 2 | Όχι |  |
| M06-03 | AuctionSniper Intelligence | auction deadlines | 2 | Όχι |  |
| M06-04 | AuctionSniper Intelligence | price alerts | 2 | Όχι |  |
| M06-05 | AuctionSniper Intelligence | matched variants | 2 | Όχι |  |
| M06-06 | AuctionSniper Intelligence | no automatic bid | 2 | Όχι |  |
| M07-01 | TrueBid Calculator | hammer input | 1 | Μερικώς | Υπολογιστής πώλησης, όχι TrueBid |
| M07-02 | TrueBid Calculator | tiered buyers premium | 1 | Όχι |  |
| M07-03 | TrueBid Calculator | tax base selection | 1 | Όχι |  |
| M07-04 | TrueBid Calculator | shipping insurance | 1 | Όχι |  |
| M07-05 | TrueBid Calculator | FX conversion | 1 | Όχι |  |
| M07-06 | TrueBid Calculator | inverse max bid | 1 | Όχι |  |
| M07-07 | TrueBid Calculator | fee provenance | 1 | Όχι |  |
| M08-01 | CoinExit Optimizer | dealer offer input | 4 | Όχι |  |
| M08-02 | CoinExit Optimizer | auction fee comparison | 4 | Όχι |  |
| M08-03 | CoinExit Optimizer | private sale cost | 4 | Όχι |  |
| M08-04 | CoinExit Optimizer | net proceeds range | 4 | Μερικώς | Καθαρό αποτέλεσμα στον υπολογιστή πώλησης |
| M08-05 | CoinExit Optimizer | time horizon | 4 | Όχι |  |
| M08-06 | CoinExit Optimizer | channel assumptions | 4 | Όχι |  |
| M09-01 | HiddenTreasure Lot Analyzer | lot photo segmentation | 3 | Όχι |  |
| M09-02 | HiddenTreasure Lot Analyzer | candidate identification | 3 | Όχι |  |
| M09-03 | HiddenTreasure Lot Analyzer | human correction | 3 | Όχι |  |
| M09-04 | HiddenTreasure Lot Analyzer | combined range | 3 | Όχι |  |
| M09-05 | HiddenTreasure Lot Analyzer | uncertain item flag | 3 | Όχι |  |
| M09-06 | HiddenTreasure Lot Analyzer | cost preview | 3 | Όχι |  |
| M10-01 | CoinShield AI | weight tolerance | 3 | Όχι |  |
| M10-02 | CoinShield AI | diameter tolerance | 3 | Όχι |  |
| M10-03 | CoinShield AI | edge checklist | 3 | Όχι |  |
| M10-04 | CoinShield AI | image anomaly flags | 3 | Όχι |  |
| M10-05 | CoinShield AI | risk evidence | 3 | Όχι |  |
| M10-06 | CoinShield AI | expert referral | 3 | Όχι |  |
| M11-01 | SlabGuard | certification capture | 3 | Όχι |  |
| M11-02 | SlabGuard | issuer verification link | 3 | Όχι |  |
| M11-03 | SlabGuard | manual status | 3 | Όχι |  |
| M11-04 | SlabGuard | duplicate certificate within own vault | 3 | Όχι |  |
| M11-05 | SlabGuard | photo comparison | 3 | Όχι |  |
| M11-06 | SlabGuard | unverified warning | 3 | Όχι |  |
| M12-01 | CoinFingerprint | local perceptual hash | 3 | Όχι |  |
| M12-02 | CoinFingerprint | consented image matching | 3 | Όχι |  |
| M12-03 | CoinFingerprint | candidate similarity | 3 | Όχι |  |
| M12-04 | CoinFingerprint | human confirmation | 3 | Όχι |  |
| M12-05 | CoinFingerprint | false positive handling | 3 | Όχι |  |
| M12-06 | CoinFingerprint | provenance linkage | 3 | Όχι |  |
| M13-01 | Collector Scam Radar | seller checklist | 3 | Όχι |  |
| M13-02 | Collector Scam Radar | price anomaly | 3 | Όχι |  |
| M13-03 | Collector Scam Radar | photo reuse candidate | 3 | Όχι |  |
| M13-04 | Collector Scam Radar | payment risk hints | 3 | Όχι |  |
| M13-05 | Collector Scam Radar | source link | 3 | Όχι |  |
| M13-06 | Collector Scam Radar | no definitive accusation | 3 | Όχι |  |
| M14-01 | GradeROI | grading costs | 2 | Όχι |  |
| M14-02 | GradeROI | scenario probabilities | 2 | Όχι |  |
| M14-03 | GradeROI | net expected proceeds | 2 | Όχι |  |
| M14-04 | GradeROI | break-even grade | 2 | Όχι |  |
| M14-05 | GradeROI | sensitivity | 2 | Όχι |  |
| M14-06 | GradeROI | grading risk disclaimer | 2 | Όχι |  |
| M15-01 | Rarity Intelligence | mintage source | 2 | Όχι |  |
| M15-02 | Rarity Intelligence | population snapshot | 2 | Όχι |  |
| M15-03 | Rarity Intelligence | resubmission caveat | 2 | Όχι |  |
| M15-04 | Rarity Intelligence | market frequency | 2 | Όχι |  |
| M15-05 | Rarity Intelligence | variety confidence | 2 | Όχι |  |
| M15-06 | Rarity Intelligence | unknown rarity | 2 | Όχι |  |
| M16-01 | CoinCondition Lab | photo quality check | 3 | Όχι |  |
| M16-02 | CoinCondition Lab | surface observations | 3 | Όχι |  |
| M16-03 | CoinCondition Lab | wear indicators | 3 | Όχι |  |
| M16-04 | CoinCondition Lab | cleaning flags | 3 | Όχι |  |
| M16-05 | CoinCondition Lab | manual grade range | 3 | Όχι |  |
| M16-06 | CoinCondition Lab | no certified grade | 3 | Όχι |  |
| M17-01 | Provenance Tracker | chronological events | 4 | Όχι |  |
| M17-02 | Provenance Tracker | ownership evidence | 4 | Όχι |  |
| M17-03 | Provenance Tracker | auction reference | 4 | Όχι |  |
| M17-04 | Provenance Tracker | conflict flags | 4 | Όχι |  |
| M17-05 | Provenance Tracker | redacted report | 4 | Όχι |  |
| M17-06 | Provenance Tracker | consent controls | 4 | Όχι |  |
| M18-01 | Collector Legacy | private beneficiary instructions | 1 | Όχι |  |
| M18-02 | Collector Legacy | inventory export | 1 | Υπάρχει | Εξαγωγή JSON συλλογής και λογαριασμού |
| M18-03 | Collector Legacy | executor checklist | 1 | Όχι |  |
| M18-04 | Collector Legacy | offline encrypted backup guidance | 1 | Όχι |  |
| M18-05 | Collector Legacy | no automatic access | 1 | Όχι |  |
| M18-06 | Collector Legacy | legal disclaimer | 1 | Όχι |  |
| M19-01 | Collector Insurance Vault | receipt vault | 5 | Όχι |  |
| M19-02 | Collector Insurance Vault | replacement range | 5 | Όχι |  |
| M19-03 | Collector Insurance Vault | evidence export | 5 | Όχι |  |
| M19-04 | Collector Insurance Vault | policy fields | 5 | Όχι |  |
| M19-05 | Collector Insurance Vault | valuation date | 5 | Όχι |  |
| M19-06 | Collector Insurance Vault | redaction | 5 | Όχι |  |
| M20-01 | Collectible Wealth Manager | cost basis | 1 | Μερικώς | Συνολικό κόστος αγοράς |
| M20-02 | Collectible Wealth Manager | realized P&L | 1 | Όχι |  |
| M20-03 | Collectible Wealth Manager | unrealized P&L | 1 | Όχι |  |
| M20-04 | Collectible Wealth Manager | currency normalization | 1 | Όχι |  |
| M20-05 | Collectible Wealth Manager | allocation chart | 1 | Όχι |  |
| M20-06 | Collectible Wealth Manager | stress test | 1 | Όχι |  |
| M20-07 | Collectible Wealth Manager | value history | 1 | Όχι |  |
| M21-01 | Dealer Intelligence Suite | team roles | 5 | Όχι |  |
| M21-02 | Dealer Intelligence Suite | inventory status | 5 | Όχι |  |
| M21-03 | Dealer Intelligence Suite | bulk valuation queue | 5 | Όχι |  |
| M21-04 | Dealer Intelligence Suite | margin calculator | 5 | Όχι |  |
| M21-05 | Dealer Intelligence Suite | offer builder | 5 | Όχι |  |
| M21-06 | Dealer Intelligence Suite | white-label report | 5 | Όχι |  |
| M21-07 | Dealer Intelligence Suite | seat limit | 5 | Όχι |  |
| M22-01 | Collection Gap Finder | series checklist | 1 | Όχι |  |
| M22-02 | Collection Gap Finder | owned variants | 1 | Όχι |  |
| M22-03 | Collection Gap Finder | wishlist | 1 | Όχι |  |
| M22-04 | Collection Gap Finder | completion ratio | 1 | Όχι |  |
| M22-05 | Collection Gap Finder | duplicate variant warning | 1 | Όχι |  |
| M23-01 | Collection Health Score | documentation completeness | 2 | Όχι |  |
| M23-02 | Collection Health Score | concentration flag | 2 | Όχι |  |
| M23-03 | Collection Health Score | staleness score | 2 | Όχι |  |
| M23-04 | Collection Health Score | missing receipts | 2 | Όχι |  |
| M23-05 | Collection Health Score | risk explanations | 2 | Όχι |  |
| M24-01 | Public Tools & Learn | gold melt | 1 | Όχι |  |
| M24-02 | Public Tools & Learn | silver melt | 1 | Όχι |  |
| M24-03 | Public Tools & Learn | auction fee | 1 | Μερικώς | Προμήθεια στον υπολογιστή πώλησης |
| M24-04 | Public Tools & Learn | FX calculator | 1 | Όχι |  |
| M24-05 | Public Tools & Learn | weight reference | 1 | Όχι |  |
| M24-06 | Public Tools & Learn | premium calculator | 1 | Όχι |  |
| M24-07 | Public Tools & Learn | grade cost calculator | 1 | Όχι |  |
| M24-08 | Public Tools & Learn | collection value worksheet | 1 | Μερικώς | Σύνολα κόστους και εκτίμησης στο Vault |
| M24-09 | Public Tools & Learn | coin comparison | 1 | Όχι |  |
| M24-10 | Public Tools & Learn | cert lookup links | 1 | Όχι |  |
| M24-11 | Public Tools & Learn | scam checklist | 1 | Όχι |  |
| M24-12 | Public Tools & Learn | glossary | 1 | Μερικώς | Όροι αποτίμησης στην εγκυκλοπαίδεια |
| M25-01 | Expansion Collectibles | banknotes schema | 6 | Μερικώς | Πεδία καταχώρισης στο Vault (docs/CATEGORIES.md). Χωρίς δεδομένα αγοράς |
| M25-02 | Expansion Collectibles | medals schema | 6 | Μερικώς | Πεδία καταχώρισης στο Vault (docs/CATEGORIES.md). Χωρίς δεδομένα αγοράς |
| M25-03 | Expansion Collectibles | stamps schema | 6 | Μερικώς | Πεδία καταχώρισης στο Vault (docs/CATEGORIES.md). Χωρίς δεδομένα αγοράς |
| M25-04 | Expansion Collectibles | watches schema | 6 | Μερικώς | Πεδία καταχώρισης στο Vault (docs/CATEGORIES.md). Χωρίς δεδομένα αγοράς |
| M25-05 | Expansion Collectibles | bullion schema | 6 | Μερικώς | Πεδία καταχώρισης στο Vault (docs/CATEGORIES.md). Χωρίς δεδομένα αγοράς |
| M25-06 | Expansion Collectibles | category adapters | 6 | Μερικώς | Κοινό μητρώο κατηγοριών, υπολογισμοί με αριθμούς του χρήστη |
