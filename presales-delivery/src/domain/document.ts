export type DocumentBlock={kind:'heading';level:number;text:string}|{kind:'paragraph'|'quote';text:string}|{kind:'item';text:string;marker:string}|{kind:'code';text:string;language:string}|{kind:'table';rows:string[][]};
/** 仅解析常用文档结构，所有原始 HTML、链接及脚本保持普通文本。 */
export function documentBlocks(content:string):DocumentBlock[] {
  const lines=content.split('\n'),blocks:DocumentBlock[]=[];
  for(let i=0;i<lines.length;i++) {
    const raw=lines[i]!.trim(),line=i+1<lines.length&&lines[i+1]!.trim()?raw.replace(/(?<!\\)\\$/,''):raw;if(!line || /^[-*_]{3,}$/.test(line))continue;
    const fence=/^(`{3,}|~{3,})([\w-]*)\s*$/.exec(line);
    if(fence){const source:string[]=[],close=new RegExp('^'+fence[1]![0]+'{'+fence[1]!.length+',}\\s*$');while(i+1<lines.length&&!close.test(lines[i+1]!.trim()))source.push(lines[++i]!);if(i+1<lines.length)i++;blocks.push({kind:'code',language:fence[2]!,text:source.join('\n')});continue;}
    if(/^> ?/.test(line)){const quoted=[line.replace(/^> ?/,'')];while(i+1<lines.length&&/^> ?/.test(lines[i+1]!.trim()))quoted.push(lines[++i]!.trim().replace(/^> ?/,''));blocks.push({kind:'quote',text:quoted.join('\n')});continue;}
    const heading=/^(#{1,4})\s+(.+)$/.exec(line);
    if(heading){blocks.push({kind:'heading',level:heading[1]!.length,text:heading[2]!});continue;}
    if(line.includes('|') && i+1<lines.length && /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[i+1]!.trim())) {
      const cells=(v:string)=>v.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim());
      const rows=[cells(line)];i++;
      while(i+1<lines.length && lines[i+1]!.includes('|') && lines[i+1]!.trim()){rows.push(cells(lines[++i]!));}
      blocks.push({kind:'table',rows});continue;
    }
    const item=/^([-*]|\d+[.)、])\s+(.+)$/.exec(line);
    blocks.push(item?{kind:'item',marker:item[1]!,text:item[2]!}:{kind:'paragraph',text:line});
  }
  return blocks;
}
const escape=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function inline(text:string){return escape(text).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>');}
export function documentHtml(title:string,content:string,sources:string[]):string {
  const body=documentBlocks(content).map(b=>b.kind==='heading'?`<h${Math.min(b.level+1,4)}>${inline(b.text)}</h${Math.min(b.level+1,4)}>`:b.kind==='table'?`<table>${b.rows.map((r,i)=>`<tr>${r.map(c=>`<${i?'td':'th'}>${inline(c)}</${i?'td':'th'}>`).join('')}</tr>`).join('')}</table>`:b.kind==='quote'?`<blockquote>${inline(b.text).replace(/\n/g,'<br>')}</blockquote>`:b.kind==='item'?`<ul><li>${inline(b.text)}</li></ul>`:`<p>${inline(b.text)}</p>`).join('\n');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escape(title)}</title><style>body{font:16px/1.85 system-ui,sans-serif;max-width:70ch;margin:48px auto;padding:0 24px;color:CanvasText;background:Canvas}h1{font-size:28px}h2,h3,h4{line-height:1.5;margin-top:28px}table{border-collapse:collapse;width:100%}td,th{border:1px solid GrayText;padding:8px;text-align:left}footer{margin-top:40px;border-top:1px solid GrayText;padding-top:16px;font-size:13px}ul{margin:6px 0;padding-left:22px}@media print{body{margin:0;max-width:none}}</style><body><h1>${escape(title)}</h1>${body}<footer>资料依据：${sources.map(escape).join('；')}</footer></body></html>`;
}
