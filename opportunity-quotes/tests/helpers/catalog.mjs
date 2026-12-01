import { loadDomain } from './domain.mjs';
export const { presetQuote } = await loadDomain('tests/helpers/scenarios.ts');
export const sampleCatalog = () => ({ schemaVersion: 1, confirmed: false, items: ['equipment', 'distribution', 'project', 'recurring'].flatMap(mode => presetQuote(mode).lines.map(line => ({ mode, currency: 'CNY', free: false, line: { ...line, id: `${mode}_${line.id}`, included: true, discount: '0' } }))) });
