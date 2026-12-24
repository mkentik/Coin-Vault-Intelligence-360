// Who is responsible for the service, and a notice for all members. Kept in the database only.
import {rpc} from './cloud.mjs';
import {el, span, card, field} from './ui.mjs';
import {put} from './i18n.mjs';

export function serviceSection(info, {run, say, render}) {
  const inputs = {}, make = (key, text, props) => { const [label, input] = field(text, {value: info?.[key] ?? '', autocomplete: 'off', ...props}); inputs[key] = input; return label; };
  const form = el('form', {className: 'stack', onsubmit: run(async e => {
    e.preventDefault();
    await rpc('admin_service_info', {p: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]))});
    say(['Αποθηκεύτηκε. Φαίνεται ήδη στις σελίδες.', 'Saved. The pages already show it.']); await render();
  })},
    make('name', ['Ονοματεπώνυμο', 'Full name'], {required: true, minLength: 3, maxLength: 120}),
    make('address', ['Ταχυδρομική διεύθυνση', 'Postal address'], {required: true, minLength: 5, maxLength: 200}),
    make('contact', ['Email επικοινωνίας', 'Contact email'], {required: true, type: 'email', maxLength: 254}),
    make('data_contact', ['Email για θέματα δεδομένων', 'Email for data questions'], {required: true, type: 'email', maxLength: 254}),
    make('notice_el', ['Ανακοίνωση στα μέλη, ελληνικά (προαιρετικό)', 'Notice to the members, Greek (optional)'], {maxLength: 500}),
    make('notice_en', ['Ανακοίνωση στα μέλη, αγγλικά (προαιρετικό)', 'Notice to the members, English (optional)'], {maxLength: 500}),
    el('button', {type: 'submit', className: 'primary'}, span(['Αποθήκευση και δημοσίευση', 'Save and publish'])));
  return card(['Στοιχεία υπευθύνου και ανακοίνωση', 'Person responsible and notice'],
    info ? null : put(el('p', {className: 'note danger'}), ['Δεν υπάρχουν στοιχεία. Οι όροι δείχνουν αγκύλες. Μην προσκαλέσεις πραγματικά μέλη.', 'There are no details. The terms show brackets. Invite no real members.']),
    put(el('p', {className: 'note'}), ['Δημόσια στοιχεία: όποιος ανοίγει τους όρους ή την πολιτική απορρήτου τα διαβάζει.', 'Public details: anyone who opens the terms or the privacy policy can read them.']), form);
}
