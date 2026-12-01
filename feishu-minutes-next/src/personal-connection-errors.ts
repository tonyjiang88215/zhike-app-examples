export const personalConnectionTemporarilyUnavailable = 'user_connection_temporarily_unavailable';

export function requiresPersonalConnection(code: string) {
  return code === 'user_connection_authorization_required' || code === 'user_connection_unavailable';
}
