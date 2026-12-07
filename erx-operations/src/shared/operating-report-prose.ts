/** 只调整阅读结构，不删改原句、数值、引用或业务结论。 */
function statements(text:string):string[]{
 const result:string[]=[],stack:string[]=[];let start=0;
 const pairs:Record<string,string>={'“':'”','‘':'’','「':'」','『':'』','（':'）','(':')','【':'】'};
 for(let i=0;i<text.length;i++){
  const char=text[i]!;
  if(pairs[char])stack.push(pairs[char]!);
  else if(stack.at(-1)===char)stack.pop();
  if(!stack.length&&/[。！？；]/.test(char)){result.push(text.slice(start,i+1));start=i+1;}
 }
 if(start<text.length)result.push(text.slice(start));
 return result.filter(value=>value.trim());
}
function emphasize(text:string):string{
 if(text.includes('**'))return text;
 let count=0;
 return text.replace(/-?\d[\d,.]*(?:亿元|万元|小时|元|%|％|个|项|天|笔|条|家)/g,value=>++count<=3?`**${value}**`:value);
}

/** 已有作者排版优先；旧式长段按完整句分项，不将分析伪装成客户引文。 */
export function formatReportProse(text:string,mode:'overview'|'analysis'):string{
 if(text.split('\n').some(line=>/^\s*(?:[-*] |\d{1,3}[.)] |> )/.test(line)))return text;
 return text.split(/\n\s*\n/).map(paragraph=>{
  if(paragraph.length<=120)return paragraph;
  const parts=statements(paragraph);
  if(parts.length<2)return paragraph;
  const lead=mode==='analysis'?parts.shift():undefined,items:string[]=[];
  for(const part of parts){
   const last=items.at(-1);
   if(last&&last.length+part.length<=100)items[items.length-1]=last+part;
   else items.push(part);
  }
  return emphasize([...(lead?[lead.trim(),'']:[]),...items.map(part=>`- ${part.trim()}`)].join('\n'));
 }).join('\n\n');
}
