import type { WeeklyEvidence } from '../../shared/analysis.js';

type Unit={kind:'number'|'percent';unitLabel?:string};
type Cell={slotId:string;value:string|null;status:'ok'|'no_data'|'not_applicable'};
type Measure={slotId:string;label:string;unit:Unit};
type ReportEvidence={dataset:string;notes:string[]};

function valueOf(raw:string,label:string):{value:string;unit:Unit}|null {
  const text=raw.trim().replace(/,/g,'');
  const match=text.match(/^([+-]?\d+(?:\.\d+)?)(?:\s*(%|％|万元|元|人次|人|项|次))?$/);
  if(!match?.[1])return null;
  const suffix=match[2]??(label.includes('/ %')?'%':label.match(/\/\s*(人次|人|项|次)/)?.[1]);
  if(suffix==='%'||suffix==='％')return {value:String(Number(match[1])/100),unit:{kind:'percent'}};
  const unitLabel=suffix??(/人数|缺口/.test(label)?'人':/项目数|涉及项目/.test(label)?'项':undefined);
  return {value:match[1],unit:{kind:'number',...(unitLabel?{unitLabel}:{})}};
}

function metricPeriod(e:WeeklyEvidence,label:string){
  if(e.section!=='overview')return e.period;
  if(label.includes('长保项目总数'))return '2026-11-16 至 2026-11-22';
  if(/周配置|已知配置缺口/.test(label))return '2026-11-09 至 2026-11-15';
  if(label.includes('超龄'))return e.week==='current'?'2026-11-09 至 2026-11-15':'2026-11-02 至 2026-11-08';
  return e.period;
}

/** 只转换已读取的同源结果，不补查、不把缺失补零、不把分页清单当全量。 */
export function reportEvidenceFor(e:WeeklyEvidence):ReportEvidence[]{
  if(e.dataKind!=='historical')return [];
  const out:ReportEvidence[]=[];
  const push=(body:Record<string,unknown>,period:string,extra:string[]=[])=>{
    const dates=period.match(/20\d{2}-\d{2}-\d{2}/g);
    if(!dates?.length)return;
    const dataset=JSON.stringify({title:`${e.scope} · ${e.title}`,period:{label:period.slice(0,80)},
      dataAsOf:`${dates.at(-1)}T00:00:00+08:00`,source:{provider:'app',tool:'read-weekly-evidence',label:e.source.slice(0,120)},...body});
    if(dataset.length>8192)throw new Error('报告依据超过单组容量，请缩小项目范围。');
    out.push({dataset,notes:[...e.notes,...extra,'本报告仅识别需核实的数据信号：没有合同岗位要求、有效证书核验和实际排班证据，不得称为合规缺口、违法或违约，不建议直接辞退、清退或替换人员。消控证持证数高于应配不能证明储备充裕、总量超配或可调剂。需核对项目包含实配未记录项目，不能全部称为已知缺口项目。建议须指向已读取的具体项目和需核对的记录；不编造合同、双人值守要求、负责人、时限或企业已确定的决策。不同日期的快照不能解释同一时点总量与局部差异。'].slice(0,16)});
  };
  const groups=new Map<string,{label:string;value:string;unit:Unit}[]>();
  for(const metric of e.metrics){
    const parsed=valueOf(metric.value,metric.label);
    if(!parsed)continue;
    const period=metricPeriod(e,metric.label), values=groups.get(period)??[];
    values.push({label:metric.label,...parsed});groups.set(period,values);
  }
  for(const [period,metrics]of groups)for(let offset=0;offset<metrics.length;offset+=8){
    const chunk=metrics.slice(offset,offset+8);
    push({measures:chunk.map((m,i)=>({slotId:`m${i+1}`,label:m.label,unit:m.unit})),
      dimensions:[],rows:[],totals:chunk.map((m,i)=>({slotId:`m${i+1}`,value:m.value,status:'ok'})),coverage:'complete'},period,
      ['汇总指标覆盖工具声明的筛选范围；各指标的分母和日期以说明为准。']);
  }
  const numeric=e.columns.map((label,index)=>({label,index,example:e.rows.map(row=>valueOf(row[index]??'',label)).find(Boolean)})).filter(column=>column.example);
  const dimensions=e.columns.map((label,index)=>({label,index})).filter(column=>!numeric.some(n=>n.index===column.index));
  for(let col=0;col<numeric.length;col+=8){
    const cols=numeric.slice(col,col+8);
    const measures:Measure[]=cols.map((c,i)=>({slotId:`m${i+1}`,label:c.label,unit:c.example!.unit}));
    for(let offset=0;offset<e.rows.length;offset+=5){
      const chunk=e.rows.slice(offset,offset+5);
      push({measures,dimensions:dimensions.map((d,i)=>({id:`d${i+1}`,label:d.label})),
        rows:chunk.map((row,i)=>({id:`row${offset+i+1}`,groups:dimensions.map(d=>({label:(row[d.index]||'未记录').slice(0,120)})),
          cells:cols.map((c,j):Cell=>{const parsed=valueOf(row[c.index]??'',c.label);return {slotId:`m${j+1}`,value:parsed?.value??null,status:parsed?'ok':'no_data'};})})),
        totals:measures.map(m=>({slotId:m.slotId,value:null,status:'not_applicable'})),coverage:'limited'},e.period,
        [`原查询共 ${e.totalRows} 条，本次工具返回 ${e.rows.length} 条；此数据组仅是其中 ${chunk.length} 条明细，不用于推算全量合计或占比。长文本最多保留120字，完整原文可在看板依据查看。`]);
    }
  }
  if(out.length>12)throw new Error('报告依据类别过多，请缩小项目范围。');
  return out;
}
