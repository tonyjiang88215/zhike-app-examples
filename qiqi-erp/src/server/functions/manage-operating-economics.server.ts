import { manageOperatingEconomics } from '../operating-economics-cache.js';
export default async function(input:Parameters<typeof manageOperatingEconomics>[0]) { return manageOperatingEconomics(input); }
