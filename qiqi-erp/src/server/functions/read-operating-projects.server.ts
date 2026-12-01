import { readOperatingProjects } from '../customer-operations/operating-projects.js';
export default async function (input: { recordId: string }) { return readOperatingProjects(input); }
