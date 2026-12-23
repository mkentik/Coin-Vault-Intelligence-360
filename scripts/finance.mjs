// Writes docs/PHASE3-FINANCIAL-SIMULATION.md from the same arithmetic the admin page uses.
//   node scripts/finance.mjs
import {writeFileSync} from 'node:fs';
import {contribution, business, trialCostPerSubscriber, ASSUMPTIONS as A} from '../public/assets/profit.mjs';

const PLANS = [['Starter', 299, 2999, 15], ['Collector', 499, 4999, 35], ['Intelligence', 899, 8999, 80], ['Dealer', 1999, 19999, 180]]
  .map(([name, monthly_cents, annual_cents, monthly_credits]) => ({name, monthly_cents, annual_cents, monthly_credits}));
const MIX = [0.5, 0.3, 0.15, 0.05];
const eur = n => n.toFixed(2).replace('.', ',') + ' €';
const table = (heads, rows) => ['| ' + heads.join(' | ') + ' |', '|' + heads.map(() => '---').join('|') + '|', ...rows.map(r => '| ' + r.join(' | ') + ' |')].join('\n');

// Worst case per credit: full token limits, two attempts, 10% currency buffer, 24% tax on the invoice.
const worst = (input, output) => (4000 * input + 800 * output) / 1e6 * 2 * 1.1 * 1.24;
const ECONOMY = worst(0.10, 0.50), ADVANCED = worst(2, 10) / 3;
const SCENARIOS = [
  ['Βασική: φθηνό μοντέλο, όλα τα credits', {}],
  ['Ακριβή χρήση: όλα τα credits στο προηγμένο μοντέλο (το επιτρέπουν μόνο Intelligence και Dealer)', {ai_per_credit: ADVANCED}, ['Intelligence', 'Dealer']],
  ['Κόστος AI 10 φορές πάνω (π.χ. μεγάλες εικόνες)', {ai_per_credit: ECONOMY * 10}],
  ['Δυσμενής: κόστος AI x10, δεδομένα 1 €, λοιπά 0,60 €, επιστροφές 8%', {ai_per_credit: ECONOMY * 10, data: 1, other: 0.6, refund_pct: 8}],
];

const margins = SCENARIOS.map(([title, change, only]) => {
  const a = {...A, ...change};
  return `### ${title}\n\n` + table(['Πλάνο', 'Τιμή με ΦΠΑ', 'Έσοδο χωρίς ΦΠΑ', 'Προμήθειες', 'AI', 'Συνεισφορά μηνιαίου', 'Συνεισφορά ετήσιου ανά μήνα'],
    PLANS.filter(p => !only || only.includes(p.name)).map(p => {
      const m = contribution(p, a, 'monthly'), y = contribution(p, a, 'annual');
      return [p.name, eur(m.gross), eur(m.net), eur(m.fees), eur(m.ai), eur(m.contribution), eur(y.contribution)];
    }));
}).join('\n\n');

const average = PLANS.reduce((s, p, i) => s + contribution(p, A).contribution * MIX[i], 0);
const projections = table(['Συνδρομητές', 'Έσοδα χωρίς ΦΠΑ', 'Έξοδα', 'Αποτέλεσμα μήνα'], [10, 50, 100, 500, 1000].map(n => {
  const b = business({subscribers: n, contributionEach: average, fixed: A.fixed, trialEach: trialCostPerSubscriber(A.trial_cost, A.conversion_pct), churn_pct: A.churn_pct});
  const revenue = PLANS.reduce((s, p, i) => s + contribution(p, A).net * MIX[i], 0) * n;
  return [n, eur(revenue), eur(revenue - b.result), eur(b.result)];
}));
const even = [50, 150, 500, 1500].map(fixed => [eur(fixed), business({subscribers: 0, contributionEach: average, fixed, trialEach: 0.6, churn_pct: A.churn_pct}).breakEven]);
const trials = table(['Μετατροπή', 'Κόστος δοκιμών ανά νέο συνδρομητή'], [1, 2, 5, 10].map(c => [c + '%', eur(trialCostPerSubscriber(A.trial_cost, c))]));

writeFileSync('docs/PHASE3-FINANCIAL-SIMULATION.md', `# Phase 3: οικονομική προσομοίωση

Το αρχείο το γράφει το \`node scripts/finance.mjs\`. Δεν είναι πρόβλεψη πωλήσεων. Δεν έχει γίνει καμία πώληση και καμία πραγματική κλήση AI.

## Υποθέσεις

| Υπόθεση | Τιμή | Πόσο ελεγμένη |
|---|---|---|
| Τιμές μοντέλων: Claude Haiku 5.5 $0,10 / $0,50 και Sonnet 5.6 $2 / $10 ανά εκατομμύριο tokens (μονάδες κειμένου) | 1 $ = 1 € | Διαβάστηκε στις 23/12/2026 από [τη σελίδα τιμών της Anthropic](https://platform.claude.com/docs/en/about-claude/pricing). Η ισοτιμία 1:1 είναι υπόθεση. |
| Προμήθεια κάρτας ΕΟΧ (Ευρωπαϊκός Οικονομικός Χώρος) | ${A.card_pct}% + ${eur(A.card_fixed)} | Από αποτέλεσμα αναζήτησης της [σελίδας Stripe Ελλάδας](https://stripe.com/en-gr/pricing). Η σελίδα δεν άνοιξε απευθείας. |
| Χρέωση συνδρομών Stripe Billing | ${A.billing_pct}% | **Μη επιβεβαιωμένη.** |
| ΦΠΑ | ${A.vat_pct}% | Ελληνικός συντελεστής. Θέλει λογιστή (πωλήσεις σε άλλες χώρες, καθεστώς απαλλαγής). |
| Φόρος στα τιμολόγια παρόχου AI | 24% | Συντηρητική υπόθεση. Θέλει λογιστή. |
| Λοιπό μεταβλητό κόστος ανά συνδρομητή | ${eur(A.other)} | Υπόθεση. |
| Επιστροφές | ${A.refund_pct}% | Υπόθεση. |
| Σταθερά έξοδα τον μήνα | ${eur(A.fixed)} | Υπόθεση. Δεν περιλαμβάνει αμοιβή δική σου ούτε φόρο εισοδήματος. |
| Μετατροπή δοκιμών, αποχωρήσεις | ${A.conversion_pct}%, ${A.churn_pct}% | Υποθέσεις χωρίς δεδομένα. |
| Μείγμα πλάνων | 50 / 30 / 15 / 5 % | Υπόθεση. |

Χειρότερο κόστος ανά credit: φθηνό μοντέλο ${ECONOMY.toFixed(4)} €, προηγμένο ${ADVANCED.toFixed(4)} €.

## Συνεισφορά ανά συνδρομητή τον μήνα

Συνεισφορά είναι ό,τι μένει από τη συνδρομή μετά τα μεταβλητά έξοδα. Δεν είναι κέρδος της επιχείρησης.

${margins}

## Αποτέλεσμα επιχείρησης (βασική περίπτωση)

Μέση συνεισφορά με το μείγμα: ${eur(average)}.

${projections}

## Νεκρό σημείο (συνδρομητές για αποτέλεσμα μηδέν)

${table(['Σταθερά έξοδα τον μήνα', 'Συνδρομητές'], even)}

## Κόστος δοκιμών

Κάθε δοκιμή κοστίζει το πολύ ${eur(A.trial_cost)} σε AI. Το ποσό πληρώνεται και για όσους δεν γίνονται συνδρομητές.

${trials}

Το ταμείο δοκιμών έχει όριο 1,50 € τον μήνα, δηλαδή 50 δοκιμές. Ο διαχειριστής αλλάζει το όριο.

## Τι δείχνουν οι αριθμοί

- Με τις τρέχουσες τιμές των μοντέλων το κόστος AI είναι μικρό μέρος της τιμής στη βασική περίπτωση.
- Στο Starter η σταθερή προμήθεια ${eur(A.card_fixed)} βαραίνει πολύ στη μηνιαία χρέωση. Το ετήσιο πλάνο την πληρώνει μία φορά.
- Το αποτέλεσμα της επιχείρησης εξαρτάται κυρίως από τον αριθμό συνδρομητών και τα σταθερά έξοδα.
`);
console.log('written');
