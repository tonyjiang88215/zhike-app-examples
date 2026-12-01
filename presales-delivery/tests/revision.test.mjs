import {test} from 'node:test';
import assert from 'node:assert/strict';
import {domain} from './helpers/domain.mjs';
const r=await domain('revision');
const doc={kind:'service',title:'服务移交',content:'# 标题\n\n重复内容\n\n重复内容\n\n顾问保留：勿改。\n',sourceIds:['customer']};
const base={opportunityId:'opp',basis:7,purpose:'acceptance',documents:[doc,{...doc,kind:'acceptance',title:'验收',content:'验收原文。'}],questions:[]};
test('局部修订追加新依据时保留未变正文的原有来源，不让补引用丢失实际修改',()=>{
 const baseline={...base,documents:[{...doc,sourceIds:['product','standard','customer']}]};
 const session=r.revisionSession(baseline,'patch',['service']),unit=session.documents[0].units.at(-1);
 const result=r.editRevision(session,{edits:[{kind:'service',unitId:unit.id,before:'顾问保留：勿改。',after:'运营核查完整性与差异。'}],rewrites:[],newDocuments:[],titles:[],citations:[{kind:'service',sourceIds:['feedback']}]});
 assert(result.candidate.documents[0].content.includes('运营核查完整性与差异。'));
 assert.deepEqual(result.candidate.documents[0].sourceIds,['product','standard','customer','feedback']);
 const full=r.editRevision(r.revisionSession(baseline,'rewrite',['service']),{edits:[],rewrites:[{...doc,sourceIds:['new-product']}],newDocuments:[],titles:[]});
 assert.deepEqual(full.candidate.documents[0].sourceIds,['new-product'],'明确全文重写仍可使用新的完整来源集合');
});
test('分段无损、重复原文用单元定位，未触及文字和配套稿逐字保留',()=>{
 const session=r.revisionSession(base,'patch',['service']);
 assert.equal(session.documents[0].units.map(u=>u.text).join(''),doc.content);
 const unit=session.documents[0].units.filter(u=>u.text.includes('重复内容'))[1];
 const result=r.editRevision(session,{edits:[{kind:'service',unitId:unit.id,before:unit.text,after:unit.text.replace('重复内容','第二处修改')}],rewrites:[],newDocuments:[],titles:[]});
 assert.equal(result.candidate.documents[0].content,doc.content.replace('重复内容\n\n顾问','第二处修改\n\n顾问'));
 assert.deepEqual(result.candidate.documents[1],base.documents[1]);
 assert.throws(()=>r.editRevision(session,{edits:[],rewrites:[doc],newDocuments:[],titles:[]}),/全文/);
 assert.throws(()=>r.editRevision(session,{edits:[{kind:'service',unitId:unit.id,before:doc.content,after:'整篇'}],rewrites:[],newDocuments:[],titles:[]}),/原文/);
});
test('全文只开放明确目标，普通入口不能覆盖基准稿；局部复核不能越过单元',()=>{
 const session=r.revisionSession(base,'rewrite',['service']);
 const result=r.editRevision(session,{edits:[],rewrites:[{...doc,content:'新的整份结构。'}],newDocuments:[],titles:[]});
 assert.equal(result.candidate.documents[0].content,'新的整份结构。');
 assert.deepEqual(result.candidate.documents[1],base.documents[1]);
 assert.throws(()=>r.editRevision(session,{edits:[],rewrites:[base.documents[1]],newDocuments:[],titles:[]}),/全文/);
 assert.throws(()=>r.assertInitialRevision(base,{...base,documents:[{...doc,content:'绕过'},base.documents[1]]}),/edit-delivery/);
 const patch=r.revisionSession(base,'patch',['service'],'重复内容\n\n顾问保留');
 assert.throws(()=>r.guardRevisionCorrections(r.editRevision(patch,{edits:[],rewrites:[],newDocuments:[],titles:[]}),[{kind:'service',before:'# 标题',after:'越界'}]),/范围/);
});
test('只接受用户明确的全文命令，否定、引用、疑问、含糊输入不升级',()=>{
 for(const text of ['请全文改写这份方案，保留事实。','请把这份方案整体重写，结构重新安排。','请全文修改'])assert.equal(r.explicitRewrite(text),true,text);
 for(const text of ['不要全文重写，只改日期。','不需要整篇修改。','“请全文改写”是客户原话，先解释。','全文修改是不是不合适？','帮我润色一下','请只修改这段，别全文重写。','客户资料：全文改写'])assert.equal(r.explicitRewrite(text),false,text);
});
test('真实模型回归：只给标题及一个换行也能精确替换，单元剩余空白无损保留',()=>{
 const candidate={...base,documents:[{...doc,content:'## 6. 交接说明\n\n保留正文。\n\n顾问补记。'}]};
 const session=r.revisionSession(candidate,'patch',['service']),unit=session.documents[0].units[0];
 const result=r.editRevision(session,{edits:[{kind:'service',unitId:unit.id,before:'## 6. 交接说明\n',after:'## 6. 后续安排与责任分工\n'}],rewrites:[],newDocuments:[],titles:[]});
 assert.equal(result.candidate.documents[0].content,candidate.documents[0].content.replace('## 6. 交接说明','## 6. 后续安排与责任分工'));
 assert.throws(()=>r.editRevision(session,{edits:[{kind:'service',unitId:unit.id,before:'保留正文。',after:'不在这个单元'}],rewrites:[],newDocuments:[],titles:[]}),/原文/);
});
