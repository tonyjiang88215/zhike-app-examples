import { afterEvent } from './afterEvent.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { showDialog, type DialogProps } from '@77-zhike/app-sdk/client';
import { DescriptionList, NativeDOM, Stack, Button, type ConversationController, type ConversationReference, type PreparedConversationReference } from '@77-zhike/app-sdk/ui';
import type { JsonValue } from '@77-zhike/app-sdk';
import type { SentDetails, VersionReference } from '../domain/quote-history.js';
import type { QuoteSnapshot } from '../domain/quote.js';
import { formatMoney } from '../domain/quote.js';
import { quoteDraftVersion } from '../domain/assistant.js';
import type { RegistrationProposal } from './components/QuoteHistoryResult.js';
import { quoteRpc } from './quoteRpc.js';
import styles from './quote-history.css?inline';

type SavedData = { kind: 'saved'; reference: VersionReference; snapshot: QuoteSnapshot };
export function versionConversationReference(ref: VersionReference): ConversationReference { return { id:`quote-version:${ref.id}`,type:'quote-version',label:ref.label,value:{recordId:ref.id} }; }
export async function prepareVersionReference(reference: ConversationReference, invoke: <T>(action: string, request: unknown) => Promise<T>): Promise<PreparedConversationReference> {
  if (reference.type !== 'quote-version' || Object.keys(reference.value).some(key => key !== 'recordId') || typeof reference.value.recordId !== 'string') throw new Error('版本引用不正确，请重新选择。');
  const data = await invoke<SavedData>('historyRead',{operation:'load',recordId:reference.value.recordId});
  return { ...versionConversationReference(data.reference), revision: await quoteDraftVersion(data.snapshot.input), snapshot: JSON.parse(JSON.stringify({reference:data.reference,input:data.snapshot.input,totals:data.snapshot.totals})) as JsonValue };
}
function HistoryForm({ mode, versions, proposal, today, submit, hideDialog }: DialogProps & { mode: 'compare' | 'sent'; versions: VersionReference[]; proposal?: RegistrationProposal; today: string; submit(text: string, refs: VersionReference[], working?: boolean): Promise<void> }) {
  const [left,setLeft]=useState('current'), [right,setRight]=useState(proposal?.reference.id ?? versions.at(-1)?.id ?? ''), [recipient,setRecipient]=useState(proposal?.details.recipient ?? ''),[channel,setChannel]=useState<SentDetails['channel']>(proposal?.details.channel ?? '微信'),[date,setDate]=useState(proposal?.details.occurredOn ?? today),[period,setPeriod]=useState<SentDetails['period']>(proposal?.details.period ?? 'day'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const changeLeft=useCallback((e:{target:{value:string}})=>setLeft(e.target.value),[]);
  const changeRight=useCallback((e:{target:{value:string}})=>setRight(e.target.value),[]);
  const changeRecipient=useCallback((e:{target:{value:string}})=>setRecipient(e.target.value),[]);
  const changeChannel=useCallback((e:{target:{value:string}})=>setChannel(e.target.value as SentDetails['channel']),[]);
  const changeDate=useCallback((e:{target:{value:string}})=>setDate(e.target.value),[]);
  const changePeriod=useCallback((e:{target:{value:string}})=>setPeriod(e.target.value as SentDetails['period']),[]);
  const command=useRef(async()=>{});command.current=async()=>{ if(busy)return;setBusy(true);setError('');try { const baseline=versions.find(v=>v.id===right);if(!baseline)throw new Error('请选择确切的已保存版本。'); if(mode==='compare'){const current=versions.find(v=>v.id===left);await submit(`比较${current?.label ?? '当前工作报价'}与${baseline.label}，解读重要差异。`,[...(current?[current]:[]),baseline],!current);}else {if(!recipient.trim()||!date)throw new Error('请填写收件人和发送日期。');await submit(`登记已发信息：${baseline.label}，收件人${recipient}，渠道${channel}，发送日期${date}，时间精度${({day:'仅日期',morning:'上午',afternoon:'下午',evening:'晚上'})[period]}。请整理待确认信息。`,[baseline]);}hideDialog(); }catch(cause){setError(cause instanceof Error?cause.message:'操作未完成');}finally{setBusy(false);} };
  const submitCommand=useCallback(()=>command.current(),[]);
  return <NativeDOM label={mode==='compare'?'选择比较版本':'登记发送信息'} styles={styles}><div className="quote-history-result history-form">
    <p>{mode==='compare'?'选择后在对话中发起比较，两份内容作为用户消息的引用。':'记录已经发生的发送；提交后还会在对话中确认，不会发送文件。'}</p>
    {mode==='compare'&&<label>本次内容<select aria-label="本次比较内容" value={left} onChange={changeLeft}><option value="current">当前工作报价</option>{versions.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>}
    <label>{mode==='compare'?'比较基准':'发出的确切版本'}<select aria-label={mode==='compare'?'比较基准':'发出的确切版本'} value={right} onChange={changeRight}>{versions.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
    {mode==='sent'&&<><label>收件人<input aria-label="登记收件人" value={recipient} onChange={changeRecipient}/></label><label>渠道<select aria-label="登记渠道" value={channel} onChange={changeChannel}>{['微信','企业微信','邮件','线下','其他'].map(item=><option key={item} value={item}>{item}</option>)}</select></label><label>发送日期<input aria-label="登记发送日期" type="date" max={today} value={date} onChange={changeDate}/></label><label>时间精度<select aria-label="发送时间精度" value={period} onChange={changePeriod}><option value="day">只知道日期</option><option value="morning">上午</option><option value="afternoon">下午</option><option value="evening">晚上</option></select></label></>}
    {error&&<p role="alert">{error}</p>}<div className="history-actions"><button type="button" disabled={busy} onClick={submitCommand}>{mode==='compare'?'在对话中比较':'带入对话核对'}</button><button type="button" disabled={busy} onClick={hideDialog}>取消</button></div>
  </div></NativeDOM>;
}
function HistoryOperations(props: DialogProps & { versions:VersionReference[];today:string;submit(text:string,refs:VersionReference[],working?:boolean):Promise<void> }) {
  const [mode,setMode]=useState<'compare'|'sent'>();
  const [error,setError]=useState('');
  if(mode) return <HistoryForm {...props} mode={mode}/>;
  return <Stack gap="small"><Button variant="ghost" onClick={()=>afterEvent(()=>setMode('compare'))}>比较版本</Button><Button variant="ghost" onClick={()=>afterEvent(()=>setMode('sent'))}>登记已发给客户</Button><Button variant="ghost" onClick={async()=>{try{await props.submit('查看这份报价已发给客户的登记。',[]);props.hideDialog();}catch(cause){setError(cause instanceof Error?cause.message:'暂时无法读取');}}}>查看已发登记</Button>{error&&<NativeDOM label="版本操作反馈"><p role="alert">{error}</p></NativeDOM>}</Stack>;
}
function HistoryLoader({load,submit,mode,proposal,...dialog}:DialogProps & {load():Promise<{items:VersionReference[];today:string}>;submit(text:string,refs:VersionReference[],working?:boolean):Promise<void>;mode:'compare'|'sent'|'operations';proposal?:RegistrationProposal}) {
  const [data,setData]=useState<{items:VersionReference[];today:string}>(),[error,setError]=useState('');
  useEffect(()=>{let active=true;void load().then(value=>{if(active)setData(value);},cause=>{if(active)setError(cause instanceof Error?cause.message:'版本暂时无法读取');});return()=>{active=false;};},[]);
  if(!data||!data.items.length)return <Stack gap="small"><NativeDOM label="版本加载状态"><p role={error?'alert':'status'}>{error||(data?'还没有可选择的已保存版本，请先保存或打开已有报价。':'正在读取已保存版本…')}</p></NativeDOM><Button variant="ghost" onClick={dialog.hideDialog}>关闭</Button></Stack>;
  return mode==='operations'?<HistoryOperations {...dialog} versions={data.items} today={data.today} submit={submit}/>:<HistoryForm {...dialog} mode={mode} versions={data.items} today={data.today} proposal={proposal} submit={submit}/>;
}
function SavedVersionLoader({load,hideDialog}:DialogProps & {load():Promise<SavedData>}) {
  const [data,setData]=useState<SavedData>(),[error,setError]=useState('');
  useEffect(()=>{let active=true;void load().then(value=>{if(active)setData(value);},cause=>{if(active)setError(cause instanceof Error?cause.message:'版本读取失败');});return()=>{active=false;};},[]);
  return <Stack gap="medium"><NativeDOM label="版本只读内容" styles={styles}><article className="quote-history-result">{!data?<p role={error?'alert':'status'}>{error||'正在读取保存版本…'}</p>:<><h3>{data.reference.label}</h3><p>含税金额 {formatMoney(data.snapshot.totals.total,data.snapshot.input.currency)}</p>{data.snapshot.input.lines.map(line=><section className="history-difference" key={line.id}><strong>{line.name}</strong><p>{line.description}<br/>{line.quantity} {line.unit} × {line.price}</p></section>)}<p>{data.snapshot.input.delivery}</p><p>付款：{data.snapshot.input.payments.map(row=>`${row.name} ${row.percent}%`).join('；')}</p><p>{data.snapshot.input.exclusions}</p></>}</article></NativeDOM><Button variant="ghost" onClick={hideDialog}>关闭</Button></Stack>;
}
export function useQuoteHistory({ chat, scenario, quoteId, disabled, show, prepare }: {chat:ConversationController|null;scenario:string;quoteId:string;disabled:boolean;show():void;prepare?():Promise<void>}) {
  const latest=useRef({chat,scenario,quoteId,disabled,show,prepare});latest.current={chat,scenario,quoteId,disabled,show,prepare};
  const [pendingId,setPendingId]=useState<string>();
  const invoke=async<T,>(action:string,request:unknown):Promise<T>=>{const value=latest.current;if(action==='historyRead')await value.prepare?.();return quoteRpc<T>(action,{scenario:value.scenario,...(value.quoteId?{quoteId:value.quoteId}:{}),request});};
  const send=async(text:string,refs:VersionReference[]=[],working=false)=>{const value=latest.current;if(!value.chat?.state.canSend||value.disabled)throw new Error('请等待当前处理完成后再继续。');value.show();await value.chat.send({text,references:[...(working?[{id:`quote-working:${value.scenario}:${value.quoteId}`,type:'quote-working',label:'本次工作报价',value:{scenario:value.scenario,quoteId:value.quoteId}}]:[]),...refs.map(versionConversationReference)]});};
  // 弹层必须在真实用户事件内立即受理；异步资料在弹层挂载后读取，不能等待RPC后再申请已结束的事件。
  const view=async(recordId:string)=>{void showDialog({title:'已保存版本 · 只读',Dialog:props=><SavedVersionLoader {...props} load={()=>invoke<SavedData>('historyRead',{operation:'load',recordId})}/>}).catch(cause=>setNotice(cause instanceof Error?cause.message:'版本暂时无法打开'));};
  const form=(mode:'compare'|'sent'|'operations',proposal?:RegistrationProposal)=>{void showDialog({title:mode==='compare'?'比较版本':mode==='sent'?'登记已发给客户':'版本与已发',Dialog:props=><HistoryLoader {...props} mode={mode} proposal={proposal} submit={send} load={()=>invoke<{items:VersionReference[];today:string}>('historyRead',{operation:'versions',...(proposal?{recordId:proposal.reference.id}:{})})}/>}).catch(cause=>setNotice(cause instanceof Error?cause.message:'版本操作暂时无法打开'));};
  const commands=useRef({compare:()=>{},sent:()=>{},records:()=>{},operations:()=>{}});
  const [notice,setNotice]=useState('');
  const run=(action:()=>Promise<unknown>)=>{setNotice('正在读取版本与已发资料…');return action().then(()=>setNotice('')).catch(cause=>setNotice(cause instanceof Error?cause.message:'操作未完成，请重试。'));};
  commands.current={operations:()=>form('operations'),compare:()=>form('compare'),sent:()=>form('sent'),records:()=>run(()=>send('查看这份报价已发给客户的登记。'))};
  const openOperations = useCallback(()=>commands.current.operations(),[]);
  return { pendingId,setPendingId,notice,invoke,prepareReference:(reference:ConversationReference)=>prepareVersionReference(reference,invoke),
    context:{disabled:disabled||!chat?.state.canSend,pendingId,invoke,edit:async(proposal:RegistrationProposal)=>form('sent',proposal),view,compare:async(recordId:string)=>{const data=await invoke<SavedData>('historyRead',{operation:'load',recordId});await send('比较当前工作报价与这份已保存版本，解读重要差异。',[data.reference],true);}},
    menu:<DescriptionList.Menu.Item label="版本与已发" icon="history" onSelect={openOperations}/>,
  };
}
