import type {OperatingProjectEconomics} from '../../../shared/operating-economics.js';
type MoneyKey='income'|'cost'|'grossProfit'|'received';
/** 汇总报表已入账数值，空白明细不补零；没有任何入账值时保留null。金额以分计算。 */
export function economicsTotal(items:OperatingProjectEconomics[],key:MoneyKey){
  const values=items.map(p=>p[key]).filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));
  if(!values.length)return null;
  const cents=values.reduce((sum,value)=>sum+Math.round(value*100),0);
  if(!Number.isSafeInteger(cents))throw new Error('operating_economics_amount_limit');
  return cents/100;
}
export function customerEconomics(items:OperatingProjectEconomics[]){
  const groups=new Map<string,{id:string;name:string;projects:OperatingProjectEconomics[]}>();
  for(const p of items){if(!p.accountId)continue;let group=groups.get(p.accountId);if(!group){group={id:p.accountId,name:p.accountName??'',projects:[]};groups.set(p.accountId,group);}group.projects.push(p);}
  return [...groups.values()].map(g=>({...g,income:economicsTotal(g.projects,'income'),cost:economicsTotal(g.projects,'cost'),grossProfit:economicsTotal(g.projects,'grossProfit')}));
}
