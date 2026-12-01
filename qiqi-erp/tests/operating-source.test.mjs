import test from 'node:test';import assert from 'node:assert/strict';
import {operatingSourceDestination} from '../src/app/pages/customer-operations/operating-source.ts';
test('原文笔记回查复用当前获权客户入口，绝不构造SDK不支持的notes目标',()=>{
 assert.deepEqual(operatingSourceDestination({objectSlug:'notes',recordId:'n1'},'a1'),{kind:'record',object:'accounts',recordId:'a1'});
 assert.equal(operatingSourceDestination({objectSlug:'notes',recordId:'n1'}),null);
 assert.deepEqual(operatingSourceDestination({objectSlug:'activities',recordId:'act1'},'a1'),{kind:'record',object:'activities',recordId:'act1'});
 assert.equal(operatingSourceDestination({objectSlug:'unsupported',recordId:'r1'},'a1'),null);
});
