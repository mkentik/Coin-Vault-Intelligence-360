// The terms and the privacy policy show who is responsible. The details come from the database, not from the public code.
import {serviceInfo} from './cloud.mjs';
import {translate} from './i18n.mjs';
const FIELDS = {name: ['[ονοματεπώνυμο]', '[full name]'], address: ['[ταχυδρομική διεύθυνση]', '[postal address]'], contact: ['[email επικοινωνίας]', '[contact email]'], data_contact: ['[email για θέματα δεδομένων]', '[email for data questions]']};
const info = await serviceInfo().catch(() => null);
if (info) {
  translate(); // the Greek text is remembered before it changes
  for (const n of document.querySelectorAll('.reading [data-en]')) for (const [key, [el, en]] of Object.entries(FIELDS)) {
    n.dataset.el = n.dataset.el.replaceAll(el, () => info[key]); n.dataset.en = n.dataset.en.replaceAll(en, () => info[key]);
  }
  translate();
}
