# Staging για το Phase 2: βήματα από iPad

Staging σημαίνει δοκιμαστικό αντίγραφο, χωριστό από τη ζωντανή σελίδα. Δεν ενεργοποιείς πληρωμένο πλάνο.
Δεν έχω δει τις τρέχουσες οθόνες των δύο υπηρεσιών. Αν ένα όνομα κουμπιού διαφέρει, στείλε μου στιγμιότυπο.

## Βήμα 1. Supabase project (έγινε στις 22/12/2026)
- Παύση του `pantry-guard`, με την έγκρισή σου. Το επαναφέρεις από το dashboard με **Resume project**, μέσα σε 90 ημέρες.
  Πρώτα πρέπει να υπάρχει ελεύθερη θέση (2 ενεργά projects).
- Νέο project `coinvault-staging` (ref `mdotrjzkwtefzlfmkcgm`, Φρανκφούρτη), πλάνο Free.
- Εφαρμόστηκαν τα τρία αρχεία του `supabase/migrations/`. Συναρτήσεις, στήλες, περιορισμοί, πολιτικές και δικαιώματα
  ταυτίζονται με την τοπική βάση που πέρασε τους ελέγχους.
- Το `config/supabase.public.json` έχει τη διεύθυνση και το publishable key.
- Το `Coins Vault Pro` δεν άλλαξε.

**Η δημόσια εγγραφή είναι ανοιχτή από προεπιλογή σε νέο project. Κλείσε την (Βήμα 2) πριν κάνεις το Βήμα 3.**

## Βήμα 2. Ρυθμίσεις στο Supabase Dashboard (μόνο εσύ)
1. **Authentication → Sign In / Providers**: κλείσε το **Allow new users to sign up**. Άφησε κλειστά τα anonymous sign-ins.
2. **Authentication → Users → Add user → Create new user**: το email σου, κωδικός τουλάχιστον 12 χαρακτήρων, **Auto Confirm User**.
3. Πρόσθεσε έναν δεύτερο δοκιμαστικό χρήστη, για να δεις ότι δεν βλέπει τα δεδομένα σου.
4. **Authentication → URL Configuration**: **Site URL** `https://coinvault-staging.mkentik.workers.dev`, και στα
   **Redirect URLs** πρόσθεσε `https://coinvault-staging.mkentik.workers.dev/account/`. Χωρίς αυτό το **Ξέχασα τον κωδικό** δεν δουλεύει.
5. Στον λογαριασμό σου στο Supabase ενεργοποίησε MFA. Όποιος μπαίνει στο dashboard βλέπει όλα τα δεδομένα.

## Βήμα 3. Δεύτερος Worker στη Cloudflare
1. **Workers & Pages → Create → Import a repository** και διάλεξε το `Coin-Vault-Intelligence-360`.
2. Όνομα: `coinvault-staging`. Production branch: `phase2-auth-vault`.
3. Build command: `npm run build` (ή κενό, γιατί το `public/` είναι ήδη στο git). Deploy command: `npx wrangler deploy --name coinvault-staging`.
4. Στον παλιό Worker `coin-vault-intelligence-360` μην αλλάξεις κάτι.

Η νέα διεύθυνση έχει δικό της τοπικό αποθηκευτικό χώρο. Η συλλογή της ζωντανής σελίδας δεν εμφανίζεται εκεί.
Για να δοκιμάσεις τη μεταφορά, κάνε εξαγωγή JSON από τη ζωντανή σελίδα και εισαγωγή στο staging πριν συνδεθείς.

## Βήμα 4. Διαχειριστής
1. Στο staging άνοιξε **Λογαριασμός**, συνδέσου και πάτησε **Ενεργοποίηση δεύτερου παράγοντα**.
2. Στο Supabase **SQL Editor** τρέξε (με το email σου):
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'ΤΟ-EMAIL-ΣΟΥ';
   ```
3. Άνοιξε `/admin/`. Πρέπει να γράφει «Η δημόσια εγγραφή είναι κλειστή».

## Βήμα 5. Έλεγχος στο iPad (Safari)
1. Πρόσθεσε 2 αντικείμενα χωρίς σύνδεση στον λογαριασμό.
2. Συνδέσου, δώσε συγκατάθεση, κατέβασε το αντίγραφο, πάτησε **Σύνδεση και συγχρονισμός**.
3. Άνοιξε το staging σε δεύτερη συσκευή με τον ίδιο λογαριασμό. Πρέπει να δεις τα 2 αντικείμενα.
4. Κλείσε το δίκτυο, άλλαξε το ίδιο αντικείμενο και στις δύο, άνοιξε το δίκτυο. Πρέπει να εμφανιστεί **Συγκρούσεις**.
5. Συνδέσου με τον δεύτερο χρήστη σε ιδιωτικό παράθυρο. Δεν πρέπει να δεις κανένα αντικείμενο του πρώτου.
6. **Εξαγωγή όλων των δεδομένων λογαριασμού**: πρέπει να κατέβει αρχείο JSON.
7. Με τον δεύτερο χρήστη δοκίμασε **Διαγραφή λογαριασμού**.

## Όρια του Free που πρέπει να ξέρεις
- Το Supabase βάζει σε παύση ένα Free project με χαμηλή χρήση για 7 ημέρες ([οδηγός](https://supabase.com/docs/guides/platform/free-project-pausing)).
- Δεν υπάρχουν αντίγραφα βάσης για λήψη στο Free ([checklist](https://supabase.com/docs/guides/deployment/going-into-prod)).
- Τα όρια αλλάζουν. Έλεγξε τη [σελίδα τιμών](https://supabase.com/pricing) πριν από πραγματικούς χρήστες.
