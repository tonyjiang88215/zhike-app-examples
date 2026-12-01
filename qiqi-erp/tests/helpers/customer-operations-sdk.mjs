export { ZHIKE_API_TOKEN, ZHIKE_CURRENT_USER_TOKEN } from './runtime-sdk.mjs';
export const getSetting = key => globalThis.operatingTest.getSetting(key);
export const setSetting = (...args) => globalThis.operatingTest.setSetting(...args);
export const requireWorkspaceAdmin = () => globalThis.operatingTest.requireWorkspaceAdmin();

export const getCurrentUser = () => ({ workspaceMemberId: 'm1', displayName: '成员' });
