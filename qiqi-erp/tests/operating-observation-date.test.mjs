import test from 'node:test';import assert from 'node:assert/strict';
import {operatingObservationDate} from '../src/shared/operating-analysis.ts';
test('工作台观察日以Asia/Shanghai归一化，UTC前一天不成为管理者的今天',()=>{
 assert.equal(operatingObservationDate(new Date('2026-10-18T15:59:59Z')),'2026-10-18');
 assert.equal(operatingObservationDate(new Date('2026-10-18T16:00:00Z')),'2026-10-19');
 assert.equal(operatingObservationDate(new Date('2026-10-19T01:00:00+08:00')),'2026-10-19');
});
