"""Export one layer template: templates.py sliding|full"""
import sys,json,export_tpl
full=sys.argv[1]=='full'
d=export_tpl.export(2816,16,2 if full else 8,512 if full else 256,2112,704,128,8,not full,256,256,f'real_{sys.argv[1]}.fp')
json.dump(d,open(f'real_{sys.argv[1]}.dims.json','w'))
