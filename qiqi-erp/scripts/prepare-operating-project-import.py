"""根据目标工作空间客户映射回执生成项目上传文件；不写数据库。"""
import argparse,csv,json
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('projects');p.add_argument('mapping');p.add_argument('output');p.add_argument('--workspace-id',required=True);a=p.parse_args()
m=json.loads(Path(a.mapping).read_text(encoding='utf-8'));assert m['workspaceId']==a.workspace_id,'工作空间回执不匹配'
links=m['customerCodes'];assert len(set(links.values()))==len(links),'客户映射重复'
with open(a.projects,encoding='utf-8-sig',newline='') as f:
 reader=csv.DictReader(f);fields=list(reader.fieldnames);rows=list(reader)
if 'customer_record_id' not in fields:fields.append('customer_record_id')
keys=set();matched=0
for r in rows:
 assert r['record_key'] and r['record_key'] not in keys,'项目唯一键重复';keys.add(r['record_key'])
 code=r['customer_code'];assert not code or code in links,f'客户编码未导入: {code}'
 r['customer_record_id']=links.get(code,'');matched+=bool(r['customer_record_id'])
with open(a.output,'w',encoding='utf-8-sig',newline='') as f:
 w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
print(f'生成 {len(rows)} 个项目，明确关联 {matched} 个；其余保留待核实。')
