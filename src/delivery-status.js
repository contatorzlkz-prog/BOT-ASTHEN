const DELIVERED_STATUSES = new Set(['KIT_DELIVERED', 'SUCCESS', 'OK']);
const PENDING_STATUSES = new Set(['KIT_PENDING', 'PENDING']);
const RETRYABLE_FINAL_FAILURES = new Set([
  'PLAYER_OFFLINE',
  'PLATFORM_MISMATCH',
  'PLATFORM_UNVERIFIABLE',
  'KIT_NOT_FOUND',
  'KIT_DISABLED',
  'INVENTORY_FULL',
  'DELIVERY_DISABLED',
  'KIT_CORRUPT',
  'INVALID_REQUEST'
]);

function statusCode(value) {
  return String(value || '').trim().toUpperCase();
}

export function isDeliveryDelivered(value) {
  return DELIVERED_STATUSES.has(statusCode(value));
}

export function isDeliveryPending(value) {
  return PENDING_STATUSES.has(statusCode(value));
}

export function isRetryableFinalDeliveryFailure(value) {
  return RETRYABLE_FINAL_FAILURES.has(statusCode(value));
}

export function isFinalDeliveryOutcome(value) {
  return isDeliveryDelivered(value)
    || isDeliveryPending(value)
    || isRetryableFinalDeliveryFailure(value)
    || statusCode(value) === 'ALREADY_OWNED';
}
