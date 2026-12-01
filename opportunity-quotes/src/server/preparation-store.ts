import { DraftValidationError } from '../domain/draft.js';
import { validateConversationScenario, jsonBytes } from '../domain/quote.js';
import type { QuotePreparation } from '../domain/preparation.js';
import type { DraftPorts } from './draft-store.js';
export { preparationHash } from '../domain/preparation.js';
const fail = (): never => { throw new DraftValidationError('需求准备已变化或不可用，请重新读取当前任务。'); };
const hash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export class PreparationStore {
  constructor(private readonly ports: DraftPorts) {}
  private key() { const id = this.ports.memberId(); if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return fail(); return `quote_preparation_v1:${id}`; }
  private async write(value: QuotePreparation) { if (jsonBytes(value) > 2048) return fail(); await this.ports.kv.set(this.key(), JSON.stringify(value), { ttlInSeconds: 604800 }); return value; }
  async get(): Promise<QuotePreparation | null> {
    const raw = await this.ports.kv.get(this.key()); if (!raw) return null;
    let value: QuotePreparation; try { value = JSON.parse(raw); } catch { return fail(); }
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['schemaVersion', 'scenario', 'revision', 'opportunityId', 'previousDraftHash', 'updatedAt', 'adoption'].includes(key)) || value.schemaVersion !== 1 || typeof value.revision !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(value.revision) || typeof value.opportunityId !== 'string' || value.opportunityId && !/^[A-Za-z0-9_-]{1,100}$/.test(value.opportunityId) || value.previousDraftHash !== null && !hash(value.previousDraftHash) || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt)) || jsonBytes(value) > 2048) return fail();
    validateConversationScenario(value.scenario);
    if (Date.now() - Date.parse(value.updatedAt) > 604800000) return null;
    if (value.adoption && (typeof value.adoption !== 'object' || Array.isArray(value.adoption) || Object.keys(value.adoption).some(key => !['operationKey', 'requestHash', 'targetHash'].includes(key)) || !/^[A-Za-z0-9_-]{1,100}$/.test(value.adoption.operationKey) || !hash(value.adoption.requestHash) || !hash(value.adoption.targetHash))) return fail();
    return value;
  }
  async begin(scenario: string, opportunityId: string, previousDraftHash: string | null) {
    validateConversationScenario(scenario);
    if (typeof opportunityId !== 'string' || opportunityId && !/^[A-Za-z0-9_-]{1,100}$/.test(opportunityId) || previousDraftHash !== null && !hash(previousDraftHash)) return fail();
    const current = await this.get(); if (current?.scenario === scenario) { if (current.opportunityId !== opportunityId) return fail(); return current; }
    return this.write({ schemaVersion: 1, scenario, opportunityId, previousDraftHash, revision: crypto.randomUUID(), updatedAt: new Date().toISOString() });
  }
  async advance(scenario: string) { const current = await this.get(); if (!current || current.scenario !== scenario) return fail(); const { adoption: _adoption, ...rest } = current; return this.write({ ...rest, revision: crypto.randomUUID(), updatedAt: new Date().toISOString() }); }
  async reserve(expected: QuotePreparation, operationKey: string, requestHash: string, targetHash: string, previousDraftHash: string | null) {
    const current = await this.get();
    if (!current || current.scenario !== expected.scenario || current.revision !== expected.revision || current.previousDraftHash !== previousDraftHash || !/^[A-Za-z0-9_-]{1,100}$/.test(operationKey) || !hash(requestHash) || !hash(targetHash)) return fail();
    if (current.adoption && (current.adoption.operationKey !== operationKey || current.adoption.requestHash !== requestHash || current.adoption.targetHash !== targetHash)) return fail();
    return this.write({ ...current, adoption: { operationKey, requestHash, targetHash } });
  }
}
