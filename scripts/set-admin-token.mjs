// Admin panel parolini yangi, uzun tasodifiy qiymatga almashtiradi:  node scripts/set-admin-token.mjs
// Yangi parol .env ga va Vercel'ga yoziladi, ekranda BIR MARTA ko'rsatiladi — saqlab qo'ying. Keyin qayta deploy kerak.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const ENV = new URL('../.env', import.meta.url);
const token = randomBytes(30).toString('base64url'); // 40 belgi
const lines = readFileSync(ENV, 'utf8').split('\n').filter((l) => !/^\s*ADMIN_TOKEN\s*=/.test(l));
while (lines.length && lines[lines.length - 1] === '') lines.pop();
writeFileSync(ENV, [...lines, `ADMIN_TOKEN=${token}`, ''].join('\n'));
console.log('.env yangilandi');

spawnSync('vercel', ['env', 'rm', 'ADMIN_TOKEN', 'production', '--yes'], { stdio: 'ignore' });
const r = spawnSync('vercel', ['env', 'add', 'ADMIN_TOKEN', 'production'], { input: token, stdio: ['pipe', 'ignore', 'pipe'] });
console.log(r.status === 0 ? 'Vercel yangilandi' : `Vercel XATO: ${String(r.stderr).slice(0, 200)}`);
console.log('\nYangi admin paroli (saqlab qo\'ying, boshqa ko\'rsatilmaydi):\n\n  ' + token + '\n\nKuchga kirishi uchun: vercel --prod --yes');
