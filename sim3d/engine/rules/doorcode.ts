// The four digits a customer reads to the agent at the door. Worked out from the order's id each time, stored
// nowhere. Source: app/modules/orders/service.py:61-66 (HMAC-SHA256 of "door-code:<order id>", first 4 bytes mod
// 10000). The key here is the simulator's own; the backend's key is a secret and is not copied.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const KEY = ascii('farm2home-sim3d');

export function doorCode(orderId: string): string {
  const digest = hmac(sha256, KEY, ascii(`door-code:${orderId}`));
  const n = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
  return String(n % 10000).padStart(4, '0');
}
