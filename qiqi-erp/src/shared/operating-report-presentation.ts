import {reportSectionKeys,type OperatingReport} from './operating-report.js';

/** 调查消费完整数据；交付正文只携带选用明细与可回查的来源索引，不重复整份调查上下文。 */
export function projectOperatingReport(report:OperatingReport):OperatingReport{
 const selectedTables=new Set(report.sections.flatMap(s=>s.blocks.flatMap(b=>b.kind==='table'?[b.refId]:[])));
 const tables={...report.packet.tables};
 for(const key of reportSectionKeys){const table=tables[key];tables[key]={...table,totalRows:table.rows.length,rows:selectedTables.has(table.id)?table.rows:[]};}
 const research=report.research?.map(r=>{
  if(r.kind==='data')return {...r,items:r.items.filter(i=>i.kind==='calculation'),notes:[...r.notes,'报告保留完整筛选计算；下钻行不重复嵌入来源索引，选用的明细表保留全部行。']};
  if(r.kind==='facts'||r.kind==='opportunity')return {...r,items:r.items.map(i=>{const {evidenceRefs:_,...item}=i;return {...item,text:''};}),notes:[...r.notes,'此处保留本次实际读取的事实目录与发生日期；事实详情及商机字段可打开对应业务记录，原始依据摘录另列。']};
  const truncated=r.items.some(i=>i.text.length>600);
  return {...r,items:r.items.map(i=>({...i,text:i.text.length>600?i.text.slice(0,600)+'…（报告仅显示前600字，请打开原始记录）':i.text})),...(truncated?{notes:[...r.notes,'较长来源在报告中显示摘录，不代表全文；本次分析与发布复核使用原先实际读取的完整返回内容。']}:{} )};
 });
 return {...report,packet:{...report.packet,tables},...(research?{research}:{})};
}
