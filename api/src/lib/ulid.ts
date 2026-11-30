import { randomBytes } from 'node:crypto';

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32

/** Monotonic-enough ULID: 48-bit time + 80-bit randomness, 26 chars. */
export function ulid(now = Date.now()): string {
  const bytes = randomBytes(16);
  // encode timestamp (6 bytes)
  let time = now;
  const timeChars: string[] = new Array(10);
  for (let i = 9; i >= 0; i--) { timeChars[i] = ENCODING[time % 32]; time = Math.floor(time / 32); }
  // encode randomness (10 bytes -> 16 chars)
  let acc = 0n;
  for (let i = 6; i < 16; i++) acc = (acc << 8n) | BigInt(bytes[i]);
  const randChars: string[] = new Array(16);
  for (let i = 15; i >= 0; i--) { randChars[i] = ENCODING[Number(acc % 32n)]; acc /= 32n; }
  return timeChars.join('') + randChars.join('');
}
