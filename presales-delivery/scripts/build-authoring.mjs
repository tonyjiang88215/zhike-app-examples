import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const references=await Promise.all([
 ['standard','售前方案编写标准'],['example','项目工时协同售前方案示范'],
].map(async([kind,title])=>{
 const bytes=await readFile(resolve(root,`resources/authoring/${title}.md`));
 return {kind,title,fileName:`${title}.docx`,markdownFileName:`${title}.md`,version:'1.1',sha256:createHash('sha256').update(bytes).digest('hex'),text:bytes.toString('utf8').replace(/<!-- page -->\n?/g,'')};
}));
await writeFile(resolve(root,'src/domain/authoring-references.json'),JSON.stringify({usage:'仅学习结构、表达和质量要求；不是当前客户事实或产品能力。当前客户资料、产品依据和用户明确要求决定内容；本次已选择的企业标准优先。',references},null,2)+'\n');
