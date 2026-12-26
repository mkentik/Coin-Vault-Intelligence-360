"""The switches of the public config file: every feature is off unless it is turned on."""
import json,os,shutil,subprocess,sys,tempfile,unittest
from pathlib import Path
REPO=Path(__file__).resolve().parents[1]
BASE={'url':'https://abcdef.supabase.co','publishableKey':'sb_publishable_x'}
SITE_KEY='0x4AAAAAAAexample'
class Flags(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.out=Path(self.tmp.name)/'public'
        shutil.copytree(REPO/'public',self.out)
    def tearDown(self):self.tmp.cleanup()
    def build(self,**config):
        path=Path(self.tmp.name)/'config.json';path.write_text(json.dumps(config))
        return subprocess.run([sys.executable,str(REPO/'scripts/build.py')],capture_output=True,text=True,env={**os.environ,'COINVAULT_OUT':str(self.out),'COINVAULT_CONFIG':str(path)})
    def has(self,page):return (self.out/page/'index.html').exists()
    def text(self):return '\n'.join(p.read_text() for p in self.out.rglob('*.html'))+(self.out/'sw.js').read_text()
    def test_accounts_alone_show_no_ai_or_marketplace_test(self):
        self.assertEqual(self.build(**BASE,ai=True,market=True).returncode,0)
        self.assertTrue(self.has('ai') and self.has('market'))
        self.assertEqual(self.build(**BASE).returncode,0) # the same folder: old pages must go
        self.assertFalse(self.has('ai') or self.has('market'))
        self.assertTrue(self.has('valuation') and self.has('terms') and self.has('privacy-policy'))
        for path in ('"/ai/"','"/market/"','marketplace test','προσομοίωση'):self.assertNotIn(path,self.text(),path)
    def test_each_switch_works_alone(self):
        self.build(**BASE,ai=True);self.assertEqual((self.has('ai'),self.has('market')),(True,False))
        self.build(**BASE,market=True);self.assertEqual((self.has('ai'),self.has('market')),(False,True))
        self.assertFalse(self.has('storage'));self.assertNotIn('blob:',(self.out/'_headers').read_text())
        self.build(**BASE,media=True);self.assertTrue(self.has('storage'));self.assertIn("img-src 'self' data: blob:;",(self.out/'_headers').read_text())
        self.build(**BASE);self.assertFalse(self.has('storage'));self.assertNotIn('blob:',(self.out/'_headers').read_text())
    def test_no_accounts_means_no_features(self):
        self.assertEqual(self.build(ai=True,market=True,signup=True).returncode,0)
        for page in ('ai','market','storage','valuation','terms','privacy-policy'):self.assertFalse(self.has(page),page)
    def test_signup_stays_closed_without_check_or_final_texts(self):
        self.assertIn('needs a turnstileSiteKey',self.build(**BASE,signup=True).stderr)
        self.assertIn('legal texts are drafts',self.build(**BASE,signup=True,turnstileSiteKey=SITE_KEY).stderr)
        self.build(**BASE);self.assertIn('SIGNUP_OPEN = false',(self.out/'assets/config.mjs').read_text())
        self.assertNotIn('Δωρεάν εγγραφή',(self.out/'index.html').read_text())
    def test_invitations_to_real_members_wait_for_final_texts(self):
        self.assertIn('final legal texts',self.build(**BASE,invites=True).stderr)
        self.assertEqual(self.build(**{**BASE,'url':'http://127.0.0.1:54321'},invites=True).returncode,0)
        self.assertIn('"invites": true',(self.out/'assets/config.mjs').read_text());self.assertIn('Πρόσκληση: ο διαχειριστής',(self.out/'privacy-policy/index.html').read_text())
        self.build(**BASE);self.assertIn('"invites": false',(self.out/'assets/config.mjs').read_text());self.assertNotIn('Πρόσκληση: ο διαχειριστής',(self.out/'privacy-policy/index.html').read_text())
    def test_bad_values_are_refused(self):
        for bad in ({'ai':'true'},{'media':1},{'market':1},{'turnstileSiteKey':"x' https://evil.test"}):self.assertNotEqual(self.build(**BASE,**bad).returncode,0,bad)
    def test_csp_opens_for_turnstile_only_with_a_key(self):
        self.build();before=(self.out/'_headers').read_text()
        self.build(**BASE,turnstileSiteKey=SITE_KEY);csp=(self.out/'_headers').read_text()
        self.assertIn("script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com;",csp)
        self.build(**BASE,turnstileSiteKey=SITE_KEY);self.assertEqual(csp,(self.out/'_headers').read_text())
        self.build();self.assertEqual(before,(self.out/'_headers').read_text())
    def test_drafts_say_so(self):
        self.build(**BASE)
        for page in ('terms','privacy-policy'):self.assertIn('Σχέδιο. Δεν ισχύει ακόμα.',(self.out/page/'index.html').read_text())
if __name__=='__main__':unittest.main()
