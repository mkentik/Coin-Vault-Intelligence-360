import struct, zlib
import json,re,unittest, threading
from functools import partial
from html.parser import HTMLParser
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import urlopen
ROOT=Path(__file__).resolve().parents[1]/'public'
class Links(HTMLParser):
    def __init__(self):super().__init__();self.links=[]
    def handle_starttag(self,tag,attrs):
        for k,v in attrs:
            if k in ('href','src') and v:self.links.append(v)
# A build with accounts has /valuation/, /terms/ and /privacy-policy/. The AI and marketplace tests have their own switches.
CONFIG=(ROOT/'assets'/'config.mjs').read_text()
CLOUD='SUPABASE_URL="https' in CONFIG
AI,MARKET,MEDIA=(f'"{k}": true' in CONFIG for k in ('ai','market','media'))
EXTRA=3*CLOUD+AI+MARKET+MEDIA
class Site(unittest.TestCase):
    def test_disclaimer_is_one_tap_away_from_every_page(self):
        text=(ROOT/'privacy/index.html').read_text(encoding='utf-8')
        self.assertIn('id="disclaimer"',text)
        for part in ('Αποποίηση ευθύνης','Disclaimer','δεν πιστοποιεί γνησιότητα'):self.assertIn(part,text)
        for f in ROOT.rglob('index.html'):self.assertIn('href="/privacy/#disclaimer"',f.read_text(encoding='utf-8'),f)

    def test_links(self):
        pages=list(ROOT.rglob('index.html'));self.assertEqual(len(pages),15+EXTRA);self.assertEqual((ROOT/'market'/'index.html').exists(),MARKET);self.assertEqual((ROOT/'storage'/'index.html').exists(),MEDIA);self.assertEqual((ROOT/'ai'/'index.html').exists(),AI);self.assertEqual((ROOT/'valuation'/'index.html').exists(),CLOUD)
        all_links=set()
        for p in pages:
            html=p.read_text();self.assertIn('noindex',html)
            parser=Links();parser.feed(html)
            for url in parser.links:
                all_links.add(url);path=urlparse(url).path
                if url.startswith('/'):
                    f=ROOT/path.lstrip('/')
                    if f.is_dir():f=f/'index.html'
                    self.assertTrue(f.exists(),url)
        for url in ['https://www.facebook.com/share/g/1CVeZWr61K/','https://www.tiktok.com/@captain_collector.gr?_r=1&_t=ZS-9CRKBN9wcWy','https://www.instagram.com/captain_collector.gr?jplx=bjVwa25odDZjc2Ny','https://mkentik.gumroad.com/l/xrpzu']:
            self.assertIn(url,all_links)
    def test_legal_pages(self):
        for name in ('terms','privacy-policy'):
            page=ROOT/name/'index.html'
            if not page.exists():continue
            text=page.read_text();self.assertIn('/assets/legal.js',text);self.assertIn('[ονοματεπώνυμο]',text)
            self.assertNotIn('Ενημερώσεις με email',text)
    def test_precache(self):
        m=re.search(r'const FILES=(\[.*?\]);',(ROOT/'sw.js').read_text())
        paths=json.loads(m.group(1));self.assertEqual(len(paths),80+EXTRA);self.assertIn('/assets/import-csv.mjs',paths);self.assertIn('/assets/import-ui.mjs',paths)
        class Quiet(SimpleHTTPRequestHandler):
            def log_message(self,*args):pass
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT)))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            for path in paths:
                with urlopen(f'http://127.0.0.1:{server.server_port}{path}',timeout=3) as r:r.read();self.assertEqual(r.status,200,path)
        finally:server.shutdown();server.server_close();thread.join()
    def test_brand_icons(self):
        def png(path):
            data=(ROOT/path.lstrip('/')).read_bytes()
            self.assertEqual(data[:8],b'\x89PNG\r\n\x1a\n',path)
            raw=b'';i=8
            while i<len(data):
                n=struct.unpack('>I',data[i:i+4])[0]
                if data[i+4:i+8]==b'IDAT':raw+=data[i+8:i+8+n]
                i+=12+n
            # the first pixel of the first row is stored unfiltered, whatever the filter type
            return struct.unpack('>II',data[16:24]),tuple(zlib.decompress(raw)[1:4])
        burgundy=(0x4d,0x1a,0x2c)
        icons=json.loads((ROOT/'manifest.webmanifest').read_text())['icons']
        self.assertEqual(sorted((i['sizes'],i['purpose']) for i in icons),[('192x192','any'),('192x192','maskable'),('512x512','any'),('512x512','maskable')])
        files=json.loads(re.search(r'const FILES=(\[.*?\]);',(ROOT/'sw.js').read_text()).group(1))
        for i in icons:
            size=int(i['sizes'].split('x')[0])
            self.assertEqual(png(i['src']),((size,size),burgundy),i['src'])
            self.assertIn(i['src'],files)
        self.assertEqual(png('/assets/icons/apple-touch-icon.png'),((180,180),burgundy))
        self.assertEqual((ROOT/'favicon.ico').read_bytes()[:4],b'\x00\x00\x01\x00')
        for page in ROOT.rglob('index.html'):
            html=page.read_text()
            self.assertIn('rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png"',html,str(page))
            self.assertIn('rel="icon" href="/favicon.ico"',html,str(page))
            self.assertIn('rel="icon" type="image/svg+xml" href="/assets/home/logo.svg"',html,str(page))
        for path in ['/favicon.ico','/assets/icons/apple-touch-icon.png','/assets/home/logo.svg']:self.assertIn(path,files)
        self.assertFalse((ROOT/'assets/icon-192.png').exists(),'old green icon still published')
    def test_wrangler_previews(self):
        # Workers Builds runs `wrangler preview` for non-production branches; it fails without this block.
        text=(ROOT.parent/'wrangler.jsonc').read_text()
        config=json.loads('\n'.join(l for l in text.splitlines() if not l.lstrip().startswith('//')))
        self.assertEqual(config.get('previews'),{})
    def test_public_brand(self):
        for page in ROOT.rglob('index.html'):
            html=page.read_text()
            self.assertIn('CollectVista 360',html,str(page))
            self.assertIn('name="application-name" content="CollectVista 360"',html,str(page))
            self.assertIn('name="apple-mobile-web-app-title" content="CollectVista 360"',html,str(page))
            self.assertIn('Your World of Collectibles',html,str(page))
            self.assertNotIn('CoinVault',html,str(page))
        m=json.loads((ROOT/'manifest.webmanifest').read_text())
        self.assertEqual(m['name'],'CollectVista 360')
        self.assertEqual(m['short_name'],'CollectVista 360')
        self.assertEqual(m['scope'],'/')
        self.assertIn("'coinvault-alpha-v1'",(ROOT/'assets/vault.js').read_text())
        self.assertIn("'coinvault-auth-v1'",(ROOT/'assets/cloud.mjs').read_text())
        self.assertIn("'coinvault-sync-v1'",(ROOT/'assets/cloud.mjs').read_text())
    def test_manifest(self):
        m=json.loads((ROOT/'manifest.webmanifest').read_text())
        self.assertEqual(m['start_url'],'/app/')
        for i in m['icons']:self.assertTrue((ROOT/i['src'].lstrip('/')).exists())
        self.assertIn('Disallow: /',(ROOT/'robots.txt').read_text())
