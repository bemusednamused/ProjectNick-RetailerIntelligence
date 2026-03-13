import csv
from collections import Counter, defaultdict

input_path = 'data/BG_Retailer_Register_v2.csv'
output_summary = 'outputs/register_summary.txt'
output_inconsistencies = 'outputs/data_issues.txt'

rows = []
with open(input_path, newline='', encoding='utf-8') as f:
    reader = csv.DictReader(f)
    for r in reader:
        rows.append(r)

# basic stats
codes = [r['RET Code'] for r in rows]
companies = [r['Company Name'] for r in rows]
order_types = [r['Order Type'] for r in rows]

code_counts = Counter(codes)
order_counts = Counter(order_types)

# data issues
issues = []
for r in rows:
    code = r['RET Code']
    if code_counts[code] > 1:
        issues.append(f"Duplicate RET code {code} (company {r['Company Name']})")
    if not r['Accounts Email'].strip():
        issues.append(f"Missing email for {code} / {r['Company Name']}")
    if r['Order Type'] not in ('FS','SOR','FS+SOR'):
        issues.append(f"Invalid or missing order type for {code} / {r['Company Name']}: '{r['Order Type']}'")
    # check for 'ACTION REQUIRED' or other flags column
    flag = r.get('Status / Flags','')
    if flag and flag.strip():
        issues.append(f"Flag on {code}: {flag}")

with open(output_summary, 'w', encoding='utf-8') as f:
    f.write(f"Total rows: {len(rows)}\n")
    f.write(f"Unique RET codes: {len(code_counts)}\n")
    f.write("Order type counts:\n")
    for ot, c in order_counts.items():
        f.write(f"  {ot}: {c}\n")
    f.write("Codes with more than one occurrence:\n")
    for code, c in code_counts.items():
        if c>1:
            f.write(f"  {code}: {c}\n")

with open(output_inconsistencies, 'w', encoding='utf-8') as f:
    for issue in issues:
        f.write(issue + '\n')

print("Summary and issues written to outputs/")
