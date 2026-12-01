"""核对实际PDF、定稿字符与自然跨页表头，并渲染全部页供人工检查。"""
from collections import Counter
from hashlib import sha256
from html.parser import HTMLParser
import json
import logging
from pathlib import Path
import unicodedata

import pdfplumber

logging.getLogger('pdfminer').setLevel(logging.ERROR)
ROOT = Path(__file__).resolve().parents[3] / 'output/pdf/presales-delivery'

class Body(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside = False
        self.header = None
        self.parts, self.headers = [], []
    def handle_starttag(self, tag, attrs):
        if tag == 'body': self.inside = True
        if tag == 'thead': self.header = []
    def handle_endtag(self, tag):
        if tag == 'body': self.inside = False
        if tag == 'thead':
            self.headers.append(''.join(self.header or []))
            self.header = None
    def handle_data(self, text):
        if self.inside: self.parts.append(text)
        if self.header is not None: self.header.append(text)

def normalize(text):
    return ''.join(c for c in unicodedata.normalize('NFKC', text) if not c.isspace() and c != '•')

manifest = json.loads((ROOT / 'manifest.json').read_text())
(ROOT / 'pages').mkdir(exist_ok=True)
reports = []
for row in manifest['records']:
    content = (ROOT / (row['name'] + '.pdf')).read_bytes()
    assert sha256(content).hexdigest() == row['pdfHash']
    source = json.loads((ROOT / (row['name'] + '-source.json')).read_text())
    canonical = json.dumps(source['files'], ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
    assert sha256(canonical).hexdigest() == row['sourceHash']
    parser = Body()
    parser.feed(source['files']['index.html'])
    actual, pages = '', []
    with pdfplumber.open(ROOT / (row['name'] + '.pdf')) as pdf:
        for page in pdf.pages:
            # 底部页码位于印刷页边距内，与正文数字分开，不随意删除正文数字。
            actual += normalize(page.crop((0, 0, page.width, page.height - 35)).extract_text() or '')
            page.to_image(resolution=110).save(ROOT / 'pages' / f'{row["name"]}-p{page.page_number}.png')
            chars = [c for c in page.chars if c['text'].strip()]
            pages.append({'page':page.page_number, 'characters':len(chars),
                'minPt':min(c['size'] for c in chars),
                'outside':sum(c['x0'] < -.75 or c['x1'] > page.width + .75 or c['top'] < -.75 or c['bottom'] > page.height + .75 for c in chars)})
    expected = normalize(''.join(parser.parts))
    missing, extra = Counter(expected) - Counter(actual), Counter(actual) - Counter(expected)
    repeated = []
    for header in parser.headers:
        counts = Counter(normalize(header))
        for _ in range(len(pages) - 1):
            if counts and not counts - extra:
                extra -= counts
                repeated.append(header)
    assert not missing and not extra, (row['name'], missing, extra)
    assert len(pages) == row['pageCount'] and all(p['outside'] == 0 and p['minPt'] >= 8.9 for p in pages)
    reports.append({'name':row['name'], 'pdfHash':row['pdfHash'], 'sourceHash':row['sourceHash'],
        'sourceCharacters':len(expected), 'pdfCharacters':len(actual), 'missing':{}, 'unexplainedExtra':{},
        'repeatedTableHeaders':repeated, 'characterInventoryPassed':True, 'pages':pages,
        'boundary':'字符库存检查不证明阅读顺序或行业判断；配合同稿源码逐字比较和全部页图人工检查。'})
    print(f'{row["name"]}: {len(pages)}页，正文无缺字/无不明新增，跨页重复表头{len(repeated)}次')
(ROOT / 'pdf-content-check.json').write_text(json.dumps(reports, ensure_ascii=False, indent=2) + '\n')
