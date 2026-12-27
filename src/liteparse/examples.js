// The example scripts in the page's menu. scripts/liteparse/test.mjs runs each on the sample.
export const EXAMPLES = [
  {
    name: 'read every page',
    code: `doc = liteparse()

for page in doc['pages']:
    print(f"--- page {page['number']} of {doc['total_pages']} ---")
    print(page['text'])
`,
  },
  {
    name: 'check the sample invoice adds up',
    code: `text = liteparse()['pages'][0]['text']

rows = []
total = None
for line in text.split('\\n'):
    words = line.split()
    if line.strip().startswith('Total:'):
        total = float(words[-1])
    elif len(words) >= 4 and words[-3].isdigit() and '.' in words[-2] and '.' in words[-1]:
        rows.append((' '.join(words[:-3]), int(words[-3]), float(words[-2]), float(words[-1])))

for name, quantity, price, amount in rows:
    ok = 'ok' if abs(quantity * price - amount) < 0.005 else 'WRONG'
    print(f'{name:<26} {quantity:>4} x {price:>6.2f} = {amount:>7.2f}  {ok}')

added = sum(row[3] for row in rows)
print(f'rows add up to {added:.2f}, the invoice says {total:.2f}')
print('they match' if abs(added - total) < 0.005 else 'they DO NOT match')
`,
  },
  {
    name: 'find the biggest text',
    code: `# Every piece of text has a position and a size, in PDF points.
items = [(i['size'], p['number'], i['x'], i['y'], i['text'])
         for p in liteparse()['pages'] for i in p['items']]

for size, page, x, y, text in sorted(items, reverse=True)[:5]:
    print(f'{size:>5.1f} pt  page {page} at ({x:.0f}, {y:.0f})  {text}')
`,
  },
  {
    name: 'try to get out of the sandbox',
    code: `def attempt(what, f):
    try:
        f()
        print(what, '-> worked')
    except Exception as e:
        print(what, '->', type(e).__name__, e)

def read_a_file():
    open('/etc/passwd').read()

def read_the_environment():
    import os
    os.getenv('HOME')

def reach_the_page():
    import js

def use_the_network():
    fetch('https://example.com')

attempt('read a file', read_a_file)
attempt('read the environment', read_the_environment)
attempt('reach the page', reach_the_page)
attempt('use the network', use_the_network)
`,
  },
];
