"""Exact, counted replacements: python scripts/sub.py < spec.  Fails loudly when a target is missing or repeated."""
import sys, re
spec = sys.stdin.buffer.read().decode("utf8").replace("\r\n", "\n"); cur = None
for part in re.split(r'^@@ ', spec, flags=re.M)[1:]:
    head, body = part.split('\n', 1); path = head.strip(); s = open(path, encoding='utf8').read()
    for pair in re.split(r'^<<<<\n', body, flags=re.M)[1:]:
        a, b = pair.split('\n====\n', 1); b = "" if b.startswith(">>>>") else b.split("\n>>>>", 1)[0]
        n = s.count(a)
        if n != 1: sys.exit(f'{path}: found {n} times: {a[:90]!r}')
        s = s.replace(a, b)
    open(path, 'w', encoding='utf8', newline='\n').write(s)
