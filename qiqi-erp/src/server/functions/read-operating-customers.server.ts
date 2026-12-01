import { readOperatingCustomers, type OperatingCustomersInput } from '../customer-operations/read.js';
export default async function (input: OperatingCustomersInput) { return readOperatingCustomers(input); }
