#!/usr/bin/env python3
"""One-time import of the Google Doc (downloaded as .docx) into recipes/*.json.
Usage: python3 migrate.py Recipes.docx      (needs: pip install python-docx)
Refuses to run if recipes/ already has files, so logged cooks are never overwritten (--force to override)."""
import json, pathlib, re, sys
from build_index import build

STEP = re.compile(r'^step\s*\d+\.?$', re.I)
ING = re.compile(r'^ingredients?:?$', re.I)
PREP = re.compile(r'^(preparation|directions?|instructions?|method):?$', re.I)
TIP = re.compile(r'^tips?:?$', re.I)
NOTE = re.compile(r'^notes?:\s*(.*)', re.I)
TAGS = re.compile(r'^tags?:\s*(.*)', re.I)
LABEL = re.compile(r'^(for|to make|to serve)\b', re.I)
URL = re.compile(r'https?://[^\s)\]>]+')
QTY = re.compile(r'^[\d¼½¾⅓⅔⅛⅜⅝⅞]')


def read_docx(path):
    from docx import Document
    from docx.oxml.ns import qn
    d, out = Document(path), []
    for p in d.paragraphs:
        t = p.text.replace('\xa0', ' ').strip()
        for h in p._p.xpath('.//w:hyperlink'):
            rel = d.part.rels.get(h.get(qn('r:id')))
            if rel is not None and rel.target_ref not in t:
                t += ' ' + rel.target_ref
        t = t.strip()
        if not t:
            continue
        runs = [r for r in p.runs if r.text.strip()]
        kind = 'head' if p.style.name.startswith('Heading') else 'bold' if runs and all(r.bold for r in runs) else 'plain'
        out.append((t, kind))
    return out


def read_md(path):  # fallback for a markdown export
    out = []
    for line in open(path, encoding='utf-8'):
        t = line.strip().replace('\xa0', ' ')
        if not t:
            continue
        head = t.startswith('#')
        t = re.sub(r'\[([^\]]*)\]\((.*?)\)', r'\2', t.lstrip('# ')).replace('****', ' ')
        bold = t.startswith('**') and t.endswith('**')
        out.append((t.strip('*').strip(), 'head' if head else 'bold' if bold else 'plain'))
    return out


def is_title(t, k):
    return (k == 'bold' and len(t) < 110 and not t.endswith(':')
            and not any(x.match(t) for x in (STEP, ING, PREP, TIP, NOTE, TAGS, LABEL)))


def make(rid, title, body):
    r = dict(id=rid, title=title, source='', tags=[], ingredients=[], steps=[], legacy_notes='', season='', cooked=[])
    mode, notes = 'pre', []
    for t, k in body:
        if m := TAGS.match(t):
            r['tags'] = [x.strip().lower() for x in m[1].split(',') if x.strip()]
        elif not r['source'] and URL.search(t) and len(URL.sub('', t).strip()) < 15:
            r['source'] = URL.search(t).group().rstrip('.,')
        elif ING.match(t): mode = 'ing'
        elif STEP.match(t) or PREP.match(t): mode = 'step'
        elif TIP.match(t): mode = 'tip'
        elif m := NOTE.match(t): notes.append(m[1])
        elif mode == 'tip': notes.append('Tip: ' + t)
        elif mode != 'step' and (k == 'head' or (len(t) < 50 and LABEL.match(t)) or (k == 'bold' and mode == 'ing')):
            r['ingredients'].append('## ' + t)
        elif mode == 'pre':
            if QTY.match(t) and len(t) < 120:
                mode = 'ing'; r['ingredients'].append(t)
            else:
                notes.append(t)
        elif mode == 'ing':
            if len(t) > 60 and t.endswith('.'):
                mode = 'step'; r['steps'].append(t)
            else:
                r['ingredients'].append(t)
        else:
            r['steps'].append(t)
    r['legacy_notes'] = '\n'.join(notes)
    r['review'] = not (any(not i.startswith('## ') for i in r['ingredients']) and r['steps'])
    return r


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:70] or 'recipe'


if __name__ == '__main__':
    src = sys.argv[1]
    out = pathlib.Path('recipes'); out.mkdir(exist_ok=True)
    if any(out.glob('*.json')) and '--force' not in sys.argv:
        sys.exit('recipes/ already has files; migrating again would overwrite logged cooks. Use --force to proceed.')
    lines = read_md(src) if src.endswith('.md') else read_docx(src)
    blocks, seen, review = [], {}, []
    for t, k in lines:
        if is_title(t, k): blocks.append((t, []))
        elif blocks: blocks[-1][1].append((t, k))
    for title, body in blocks:
        s = slug(title); seen[s] = seen.get(s, 0) + 1
        if seen[s] > 1: s += f'-{seen[s]}'
        r = make(s, title, body)
        if r['review']: review.append(title)
        (out / f'{s}.json').write_text(json.dumps(r, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'{build()} recipes written, {len(review)} flagged for review')
    print('\n'.join('  - ' + t for t in review[:15]))
