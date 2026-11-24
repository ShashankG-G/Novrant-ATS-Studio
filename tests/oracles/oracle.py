#!/usr/bin/env python3
"""Independent third-party parsers used as an oracle against Novrant's own reading.
usage: oracle.py FILE  -> JSON {parser: text}"""
import sys, json, subprocess, re
f = sys.argv[1]
out = {}
if f.lower().endswith('.docx'):
    import docx
    d = docx.Document(f)
    out['python-docx-body'] = '\n'.join(p.text for p in d.paragraphs)
    cells = []
    for t in d.tables:
        for r in t.rows:
            for c in r.cells:
                cells.append(c.text)
    out['python-docx-tables'] = '\n'.join(cells)
    hf = []
    for s in d.sections:
        hf += [p.text for p in s.header.paragraphs] + [p.text for p in s.footer.paragraphs]
    out['python-docx-headerfooter'] = '\n'.join(hf)
else:
    out['pdftotext'] = subprocess.run(['pdftotext', f, '-'], capture_output=True, text=True).stdout
    out['pdftotext-raw'] = subprocess.run(['pdftotext', '-raw', f, '-'], capture_output=True, text=True).stdout
    out['pdftotext-layout'] = subprocess.run(['pdftotext', '-layout', f, '-'], capture_output=True, text=True).stdout
    try:
        from pdfminer.high_level import extract_text
        out['pdfminer'] = extract_text(f)
    except Exception as e:
        out['pdfminer'] = ''
    try:
        import pypdf
        out['pypdf'] = '\n'.join((p.extract_text() or '') for p in pypdf.PdfReader(f).pages)
    except Exception as e:
        out['pypdf'] = ''
print(json.dumps(out))
