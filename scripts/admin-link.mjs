// Bir martalik admin havolasi:  node scripts/admin-link.mjs
// Havolani ochib botda Start bosgan odam admin bo'ladi (30 daqiqa amal qiladi, bir marta ishlaydi).
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
const db = getFirestore(initializeApp({ credential: cert(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT)) }));
const code = randomBytes(12).toString('hex');
await db.doc('config/adminClaim').set({ code, expires: Date.now() + 30 * 60_000 });
const admins = (await db.doc('config/admin').get()).get('tgIds') ?? [];
console.log(`Hozirgi adminlar: ${admins.length}`);
console.log(`https://t.me/mydavo_bot?start=adm_${code}`);
process.exit(0);
