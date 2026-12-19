// Admin panel (/admin) uchun login va parol o'rnatadi:  node scripts/set-admin-login.mjs
// Parolni o'zingiz terasiz (ekranda ko'rinmaydi). Faylga va Vercel'ga parolning o'zi emas, faqat scrypt xeshi yoziladi.
// Keyin qayta deploy kerak:  npx vercel --prod --yes
import { spawnSync } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const ENV = new URL('../.env', import.meta.url);
if (!process.stdin.isTTY) {
  console.log("Bu skriptni terminalda o'zingiz ishga tushiring: parol klaviaturadan teriladi.");
  process.exit(1);
}

/** Yashirin kiritish: terilgan belgilar ekranga chiqmaydi */
function askHidden(question) {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    stdout.write(question);
    let value = '';
    const onData = (chunk) => {
      for (const c of String(chunk)) {
        if (c === '\n' || c === '\r' || c === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write('\n');
          return resolve(value);
        }
        if (c === '\u0003') {
          stdin.setRawMode(false);
          stdout.write('\n');
          process.exit(1);
        }
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else if (c >= ' ') value += c;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    stdin.on('data', onData);
  });
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const login = (await rl.question('Login (lotin harflarida, masalan ismingiz): ')).trim().toLowerCase();
rl.close();
if (!/^[a-z0-9._-]{3,40}$/.test(login)) {
  console.log("Login 3–40 belgi: lotin harflari, raqam, nuqta, chiziqcha.");
  process.exit(1);
}
const password = await askHidden('Parol (kamida 12 belgi, ekranda ko‘rinmaydi): ');
// Oson topiladigan parollar qabul qilinmaydi: panel internetda ochiq turadi
const weak =
  password.length < 12 || password.length > 200
    ? "Parol 12 belgidan kam bo'lmasin (200 dan oshmasin)."
    : /^\d+$/.test(password)
      ? "Parol faqat raqamlardan iborat bo'lmasin."
      : new Set(password.toLowerCase()).size < 6
        ? "Parolda kamida 6 xil belgi bo'lsin."
        : password.toLowerCase().includes(login) || /davo|parol|password|qwerty|admin|12345/i.test(password)
          ? "Parolda login yoki oson so'zlar (davo, parol, admin, qwerty, 12345) bo'lmasin."
          : '';
if (weak) {
  console.log(`${weak} Hech narsa o'zgarmadi.`);
  process.exit(1);
}
if ((await askHidden('Parolni yana bir marta: ')) !== password) {
  console.log("Parollar mos kelmadi. Hech narsa o'zgarmadi.");
  process.exit(1);
}

// Server ham aynan shu qoidani ishlatadi (src/server/admin-auth.ts): NFKC, scrypt N=16384 r=8 p=1, 64 bayt
const salt = randomBytes(16);
const hash = scryptSync(password.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 });
const values = { ADMIN_LOGIN: login, ADMIN_PASS: `scrypt:${salt.toString('base64url')}:${hash.toString('base64url')}` };

const lines = readFileSync(ENV, 'utf8').split('\n').filter((l) => !/^\s*(ADMIN_LOGIN|ADMIN_PASS)\s*=/.test(l));
while (lines.length && lines[lines.length - 1] === '') lines.pop();
// Avval yonidagi vaqtinchalik faylga yoziladi, keyin nomi almashtiriladi: yozish o'rtasida uzilsa ham .env butun qoladi
const TMP = new URL('../.env.tmp', import.meta.url);
writeFileSync(TMP, [...lines, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), ''].join('\n'), { mode: 0o600 });
renameSync(TMP, ENV);
console.log('.env yangilandi');

let ok = true;
for (const [name, value] of Object.entries(values)) {
  spawnSync('npx', ['vercel', 'env', 'rm', name, 'production', '--yes'], { stdio: 'ignore' });
  const r = spawnSync('npx', ['vercel', 'env', 'add', name, 'production'], { input: value, stdio: ['pipe', 'ignore', 'pipe'] });
  if (r.status !== 0) {
    ok = false;
    console.log(`Vercel XATO (${name}): ${String(r.stderr).slice(0, 200)}`);
  }
}
console.log(ok ? 'Vercel yangilandi' : "Vercel'ga yozib bo'lmadi: `npx vercel login` qilib, skriptni qayta ishga tushiring.");
console.log(`\nLogin: ${login}\nParol saqlandi (faqat xeshi). Kuchga kirishi uchun: npx vercel --prod --yes\nKeyin saytda /admin sahifasiga shu login va parol bilan kirasiz. Parol bilan har kirishda botga xabar keladi.\nParolni almashtirsangiz, ochiq turgan barcha panel sessiyalari shu zahoti yopiladi.`);
