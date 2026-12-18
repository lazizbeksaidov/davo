// To'lov qabul qilinadigan kartani sozlash:  node scripts/set-payment.mjs
// Karta raqami va egasini so'raydi, .env ga alohida qatorlar qilib yozadi va Vercel (production) muhitiga o'tkazadi.
// Raqam hech qayerga chop etilmaydi (faqat oxirgi 4 raqami ko'rsatiladi) va git'ga tushmaydi.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const ENV = new URL('../.env', import.meta.url);
const rl = createInterface({ input: process.stdin, output: process.stdout });

const luhn = (digits) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
};

let digits = '';
for (;;) {
  digits = (await rl.question('Karta raqami (16 raqam): ')).replace(/\D/g, '');
  if (digits.length !== 16) console.log('  16 ta raqam bo\'lishi kerak. Qayta kiriting.');
  else if (!luhn(digits)) console.log('  Raqamda xato borga o\'xshaydi (tekshiruv raqami mos kelmadi). Qayta kiriting.');
  else break;
}
let owner = '';
while (!owner) owner = (await rl.question('Karta egasi (ism familiya): ')).trim().slice(0, 60);
rl.close();

const card = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
const values = { PAY_CARD: card, PAY_OWNER: owner };

// .env: eski qatorlar olib tashlanadi, yangilari alohida qatorlarda qo'shiladi
let env = readFileSync(ENV, 'utf8').replace(/^(PAY_CARD|PAY_OWNER)=.*\n?/gm, '');
if (!env.endsWith('\n')) env += '\n';
writeFileSync(ENV, env + Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
console.log(`.env yangilandi: karta •••• ${digits.slice(-4)}, egasi ${owner}`);

// Vercel production muhiti
for (const [name, value] of Object.entries(values)) {
  spawnSync('vercel', ['env', 'rm', name, 'production', '--yes'], { stdio: 'ignore' });
  const r = spawnSync('vercel', ['env', 'add', name, 'production'], { input: value, stdio: ['pipe', 'ignore', 'pipe'] });
  console.log(`Vercel ${name}: ${r.status === 0 ? 'ok' : 'XATO — ' + String(r.stderr).slice(-160)}`);
}
console.log('Tayyor. Endi Claude\'ga "tayyor" deb yozing — saytni qayta deploy qiladi.');
