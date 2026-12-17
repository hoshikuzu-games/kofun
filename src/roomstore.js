// ゲーム部屋をデータベースに控えておく入れ物。サーバーが再起動 (デプロイ・休止からの復帰) しても、遊んでいる部屋が消えないようにする
module.exports = function roomStore(db, kind) {
  return {
    save: (id, json) => db.run('INSERT INTO game_rooms (kind, id, data, updated_at) VALUES (?, ?, ?, unixepoch()) ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', [kind, id, json]),
    remove: (id) => db.run('DELETE FROM game_rooms WHERE kind = ? AND id = ?', [kind, id]),
    loadAll: () => db.all('SELECT id, data FROM game_rooms WHERE kind = ? AND updated_at > unixepoch() - 86400', [kind]),
    sweep: () => db.run('DELETE FROM game_rooms WHERE updated_at < unixepoch() - 86400'),
  };
};
