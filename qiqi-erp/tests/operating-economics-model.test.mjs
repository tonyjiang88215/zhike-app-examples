import test from 'node:test';import assert from 'node:assert/strict';
import {customerEconomics,economicsTotal} from '../src/app/pages/customer-operations/economics-model.ts';
test('客户金额按稳定映射汇总，独立项目不混入，负利润和未知保持原意',()=>{
 const items=[{id:'p1',accountId:'a1',accountName:'同名客户',cost:0.1,grossProfit:-10},{id:'p2',accountId:'a1',accountName:'同名客户',cost:0.2,grossProfit:4},{id:'p3',accountId:'a2',accountName:'同名客户',cost:5,grossProfit:3},{id:'p4',accountId:null,cost:999,grossProfit:999}];
 const groups=customerEconomics(items);assert.equal(groups.length,2);assert.equal(groups[0].cost,0.3);assert.equal(groups[0].grossProfit,-6);assert.equal(groups[1].cost,5);
 assert.equal(economicsTotal([{cost:1},{cost:null}],'cost'),1);assert.equal(economicsTotal([{cost:null}],'cost'),null);assert.equal(economicsTotal([],'cost'),null);
});
