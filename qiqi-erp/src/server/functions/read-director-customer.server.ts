import { readDirectorCustomer } from '../customer-operations/director-customer.js';
export default async function (input: { recordId: string }) { return readDirectorCustomer(input); }
