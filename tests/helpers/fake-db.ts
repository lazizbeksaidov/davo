// Xotiradagi soxta Firestore: server mantiqini (tranzaksiyalari bilan) haqiqiy bazasiz tekshirish uchun.
// Faqat kod ishlatadigan qismi: doc/get/set/delete/create, collection().where().limit().get(), runTransaction.
type Data = Record<string, any>;

const plain = (v: unknown): v is Data => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

/** set(..., { merge: true }) kabi: ichma-ich obyektlar qo'shiladi, FieldValue.increment hisoblanadi */
function merge(base: Data, patch: Data): Data {
  const out: Data = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    // Haqiqiy baza undefined qiymatni qabul qilmaydi (ignoreUndefinedProperties yoqilmagan)
    if (v === undefined) throw new Error(`Cannot use "undefined" as a Firestore value (field "${k}")`);
    if (v && typeof v === 'object' && typeof v.operand === 'number') out[k] = (typeof base[k] === 'number' ? base[k] : 0) + v.operand;
    else if (plain(v)) out[k] = merge(plain(base[k]) ? base[k] : {}, v);
    else out[k] = v;
  }
  return out;
}

export function fakeDb() {
  const docs = new Map<string, Data>();
  let queue: Promise<unknown> = Promise.resolve();
  const write = (path: string, data: Data, opts?: { merge?: boolean }) => void docs.set(path, merge(opts?.merge ? (docs.get(path) ?? {}) : {}, data));
  const snap = (path: string) => {
    const d = docs.get(path);
    return { exists: d !== undefined, id: path.split('/').pop()!, data: () => (d ? { ...d } : undefined), get: (field: string) => d?.[field], ref: { path } };
  };
  const doc = (path: string) => ({
    path,
    id: path.split('/').pop()!,
    get: async () => snap(path),
    set: async (data: Data, opts?: { merge?: boolean }) => write(path, data, opts),
    delete: async () => void docs.delete(path),
    create: async (data: Data) => {
      if (docs.has(path)) throw Object.assign(new Error('already exists'), { code: 6 });
      write(path, data);
    },
  });
  const query = (col: string, filters: [string, string, unknown][] = [], max = Infinity) => ({
    where: (field: string, op: string, value: unknown) => query(col, [...filters, [field, op, value]], max),
    limit: (n: number) => query(col, filters, n),
    get: async () => {
      const hits = [...docs.keys()]
        .filter((p) => p.startsWith(col + '/') && p.split('/').length === 2)
        .filter((p) => filters.every(([f, op, v]) => (op === '==' ? docs.get(p)![f] === v : op === '<' ? docs.get(p)![f] < (v as number) : op === '>' ? docs.get(p)![f] > (v as number) : false)))
        .slice(0, max);
      return { empty: !hits.length, size: hits.length, docs: hits.map(snap) };
    },
  });
  return {
    docs,
    doc,
    collection: (name: string) => query(name),
    /** Haqiqiy Firestore to'qnashgan tranzaksiyani qayta bajaradi — natija ketma-ket bajarilgandek. Bu yerda ular navbat bilan ishlaydi. */
    runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const run = queue.then(async () => {
        const writes: (() => void)[] = [];
        const out = await fn({
          // Haqiqiy tranzaksiyada barcha o'qishlar yozishlardan oldin bo'lishi shart
          get: async (ref: { path: string }) => {
            if (writes.length) throw new Error('Firestore transactions require all reads to be executed before all writes');
            return snap(ref.path);
          },
          set: (ref: { path: string }, data: Data, opts?: { merge?: boolean }) => void writes.push(() => write(ref.path, data, opts)),
          update: (ref: { path: string }, data: Data) => void writes.push(() => write(ref.path, data, { merge: true })),
          delete: (ref: { path: string }) => void writes.push(() => docs.delete(ref.path)),
        });
        writes.forEach((w) => w());
        return out;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
}
