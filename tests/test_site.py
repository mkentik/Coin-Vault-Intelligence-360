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
class Site(unittest.TestCase):
    def test_links(self):
        pages=list(ROOT.rglob('index.html'));self.assertEqual(len(pages),15)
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
    def test_precache(self):
        m=re.search(r'const FILES=(\[.*?\]);',(ROOT/'sw.js').read_text())
        paths=json.loads(m.group(1));self.assertEqual(len(paths),53)
        class Quiet(SimpleHTTPRequestHandler):
            def log_message(self,*args):pass
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT)))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            for path in paths:
                with urlopen(f'http://127.0.0.1:{server.server_port}{path}',timeout=3) as r:self.assertEqual(r.status,200,path)
        finally:server.shutdown();server.server_close();thread.join()
    def test_manifest(self):
        m=json.loads((ROOT/'manifest.webmanifest').read_text())
        self.assertEqual(m['start_url'],'/app/')
        for i in m['icons']:self.assertTrue((ROOT/i['src'].lstrip('/')).exists())
        self.assertIn('Disallow: /',(ROOT/'robots.txt').read_text())
