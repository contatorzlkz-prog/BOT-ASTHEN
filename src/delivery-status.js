const SUCCESS_STATUSES = new Set(['KIT_DELIVERED', 'SUCCESS', 'OK']);
const PENDING_STATUSES = new Set(['KIT_PENDING', 'PENDING']);

export function isSuccessfulDelivery(status) {
  return SUCCESS_STATUSES.has(String(status || ''));
}

export function isPendingDelivery(status) {
  return PENDING_STATUSES.has(String(status || ''));
}

export function requiresDeliveredItemRemoval(status) {
  return isSuccessfulDelivery(status);
}
