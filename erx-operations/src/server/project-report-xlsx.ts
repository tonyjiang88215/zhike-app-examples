type Cells = Record<string,string|number|boolean>;
const invalid = () => new Error('project_report_export_invalid');
/** 项目业务编码允许中文；仅作导出行匹配，不拼入查询条件或代替项目ID。 */
export function reportProjectCode(value:unknown):string {
  if(typeof value!=='string'||!value.trim()||value.length>100||/[\u0000-\u001f\u007f]/.test(value))throw new Error('project_report_code_invalid');
  return value;
}
const labels = new Set(['项目编码','项目编号','项目名称','客户','预算收入','预算成本','预估毛利','预估毛利率','主营业务收入','主营业务成本','毛利','毛利率','收款','付款','净额','实际利润','利润率','收入与其他收入','应付与费用','收入与其他收入（价税合计）','应付与费用（价税合计）']);
function xmlText(s:string) { return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,k:string)=>k[0]==='#'?String.fromCodePoint(k[1]?.toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1))):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"} as Record<string,string>)[k]!); }
const attr=(s:string,k:string)=>new RegExp(`\\b${k}=["']([^"']*)["']`).exec(s)?.[1];
const texts=(s:string)=>Array.from(s.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g),m=>xmlText(m[1]!)).join('');
function crc32(bytes:Uint8Array) { let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0; }
/** 只解析企企导出的 XLSX 单元格；有界内存，无文件落地、公式执行或外部实体。 */
export async function readReportXlsx(bytes:Uint8Array,projectCode:string|string[]) {
  const rawCodes=(Array.isArray(projectCode)?projectCode:[projectCode]).map(reportProjectCode);
  const codes=[...new Set(rawCodes)];
  if(!codes.length||codes.length>50||codes.some(c=>typeof c!=='string'||!c||c.length>100))throw invalid();
  if(bytes.length<22||bytes.length>512*1024)throw invalid();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
  if(end<0)throw invalid();const count=view.getUint16(end+10,true);let pos=view.getUint32(end+16,true),total=0;
  if(count>100||pos>=end)throw invalid();const xml:Record<string,string>={};
  for(let i=0;i<count;i++){
    if(pos+46>bytes.length||view.getUint32(pos,true)!==0x02014b50)throw invalid();
    const flags=view.getUint16(pos+8,true),method=view.getUint16(pos+10,true),crc=view.getUint32(pos+16,true),compressed=view.getUint32(pos+20,true),size=view.getUint32(pos+24,true),nameLen=view.getUint16(pos+28,true),extraLen=view.getUint16(pos+30,true),commentLen=view.getUint16(pos+32,true),local=view.getUint32(pos+42,true);
    const name=new TextDecoder().decode(bytes.subarray(pos+46,pos+46+nameLen));pos+=46+nameLen+extraLen+commentLen;
    if((flags&1)||size>1024*1024||(total+=size)>4*1024*1024)throw invalid();
    if(!['xl/sharedStrings.xml','xl/worksheets/sheet1.xml'].includes(name))continue;
    if(xml[name]!==undefined||local+30>bytes.length||view.getUint32(local,true)!==0x04034b50)throw invalid();
    const start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);if(start+compressed>bytes.length)throw invalid();
    let data=new Uint8Array(bytes.subarray(start,start+compressed));
    if(method===8){const stream=new Response(data).body!.pipeThrough(new DecompressionStream('deflate-raw')),reader=stream.getReader(),chunks:Uint8Array[]=[];let length=0;
      for(;;){const r=await reader.read();if(r.done)break;length+=r.value.length;if(length>size||length>1024*1024){await reader.cancel();throw invalid();}chunks.push(r.value);}
      data=new Uint8Array(length);let offset=0;for(const c of chunks){data.set(c,offset);offset+=c.length;}
    }else if(method!==0)throw invalid();
    if(data.length!==size||crc32(data)!==crc)throw invalid();const text=new TextDecoder('utf-8',{fatal:true}).decode(data);if(/<!DOCTYPE|<!ENTITY/i.test(text))throw invalid();xml[name]=text;
  }
  const sheet=xml['xl/worksheets/sheet1.xml'];if(!sheet)throw invalid();
  const strings=Array.from((xml['xl/sharedStrings.xml']??'').matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g),m=>texts(m[1]!));
  const rows:{row:number;cells:Cells}[]=[],headers:{row:number;cells:Cells}[]=[];let seen=0;const projectColumns=new Set<string>();
  for(const m of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)){
    if(++seen>5000)throw invalid();const cells:Cells={};
    for(const c of m[2]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
      const ref=attr(c[1]!,'r'),column=ref?.match(/^[A-Z]{1,3}/)?.[0],type=attr(c[1]!,'t'),body=c[2]??'',v=/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];if(!column)throw invalid();
      if(type==='inlineStr')cells[column]=texts(body);
      else if(v!==undefined){if(type==='s'){const index=Number(v);if(!Number.isSafeInteger(index)||strings[index]===undefined)throw invalid();cells[column]=strings[index]!;}
        else if(type==='str')cells[column]=xmlText(v);else if(type==='b')cells[column]=v==='1';else{const n=Number(v);if(!Number.isFinite(n))throw invalid();cells[column]=n;}}
    }
    const row=Number(attr(m[1]!,'r'));if(!Number.isSafeInteger(row)||row<1)throw invalid();
    const header=Object.fromEntries(Object.entries(cells).filter(([,v])=>typeof v==='string'&&labels.has(v)));
    if(Object.keys(header).length)headers.push({row,cells:header});
    for(const [column,value] of Object.entries(header))if(value==='项目编码'||value==='项目编号')projectColumns.add(column);
    if([...projectColumns].some(column=>codes.includes(String(cells[column]??''))))rows.push({row,cells});
  }
  if(!projectColumns.size)throw new Error('project_report_identity_column_missing');
  const names=Object.assign({},...headers.map(h=>h.cells)) as Cells;
  const nameColumns=Object.entries(names).filter(([,v])=>v==='项目名称').map(([col])=>col);
  const extractMetrics=(cellMap:Cells)=>Object.fromEntries(
    Object.entries(cellMap)
      .filter(([column])=>names[column]&&names[column]!=='项目编码'&&names[column]!=='项目编号'&&names[column]!=='项目名称')
      .map(([column,value])=>[String(names[column]),value]),
  );
  const projects=codes.map(code=>{
    const matched=rows.filter(r=>[...projectColumns].some(column=>r.cells[column]===code));
    if(matched.length>20)throw new Error('project_report_ambiguous');
    const metrics=matched.length===1?extractMetrics(matched[0]!.cells):{};
    const byName:Record<string,{count:number;metrics:Cells}>={};
    for(const item of matched){
      const rowName=nameColumns.map(col=>String(item.cells[col]??'').trim()).find(Boolean);
      if(rowName){
        byName[rowName]=byName[rowName]?{count:byName[rowName]!.count+1,metrics:{}}:{count:1,metrics:extractMetrics(item.cells)};
      }
    }
    return {projectCode:code,matchedRows:matched.length,metrics,byName,rows:matched};
  });
  return {format:'xlsx' as const,downloadBytes:bytes.length,headers,matchedRows:rows.length,metrics:codes.length===1?projects[0]!.metrics:{},rows,projects};
}
