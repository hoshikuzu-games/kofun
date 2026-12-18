// ゲーム部屋をデータベースに控えておく入れ物。サーバーが再起動 (デプロイ・休止からの復帰) しても、遊んでいる部屋が消えないようにする
module.exports = function roomStore(db, kind) {
  return {
    save: (id, json) => db.run('INSERT INTO game_rooms (kind, id, data, updated_at) VALUES (?, ?, ?, unixepoch()) ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', [kind, id, json]),
    remove: (id) => db.run('DELETE FROM game_rooms WHERE kind = ? AND id = ?', [kind, id]),
    loadAll: () => db.all('SELECT id, data FROM game_rooms WHERE kind = ? AND updated_at > unixepoch() - 86400', [kind]),
    sweep: () => db.run('DELETE FROM game_rooms WHERE updated_at < unixepoch() - 86400'),
  };
};

// どのゲームの部屋でも使える控えの出し入れ。つながり (conns) やタイマーは入れず、Set / Map は印を付けて保存する。
// 少しまとめてから保存する (broadcast のたびに呼んでよい)
const OMIT = new Set(['conns', 'timer', 'timers', 'saving']);
const replacer = (k, v) => (OMIT.has(k) ? undefined : v instanceof Set ? { __set: [...v] } : v instanceof Map ? { __map: [...v] } : v);
const reviver = (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? (v.__set ? new Set(v.__set) : v.__map ? new Map(v.__map) : v) : v);
module.exports.persister = (store) => ({
  persist(r) {
    if (!store || r.saving) return; r.saving = true;
    const t = setTimeout(() => { r.saving = false; try { store.save(r.id, JSON.stringify(r, replacer)).catch(() => {}); } catch { /* 保存できない部屋は控えない */ } }, 250); t.unref?.();
  },
  forget: (id) => { store?.remove(id).catch(() => {}); },
  async load() {
    if (!store) return [];
    const out = [];
    for (const row of await store.loadAll()) { try { out.push({ ...JSON.parse(row.data, reviver), conns: new Set(), timer: null }); } catch { /* 読めない控えは捨てる */ } }
    return out;
  },
});
