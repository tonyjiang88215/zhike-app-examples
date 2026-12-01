import { readOperatingCustomer } from '../customer-operations/read.js';
export default async function (input: { recordId: string }) { return readOperatingCustomer(input); }
