// 対局が終わったとき、遊んだ人に古墳ポイントを付ける (CPU は対象外)
const winnersOf = (kind, r) => {
  const idx = kind === 'mawashi' ? r.winner : kind === 'mahjong' ? r.g?.ranking?.[0] : r.result?.winner;
  return typeof idx === 'number' ? [r.players?.[idx]] : [];
};
function attach(kofun, games) {
  for (const [kind, g] of Object.entries(games)) {
    g.setOnEnd?.((r) => {
      const humans = (r.players || []).filter((p) => p && !p.cpu && typeof p.id === 'number' && p.id > 0);
      const winners = new Set(winnersOf(kind, r).filter((p) => p && !p.cpu).map((p) => p.id));
      for (const p of humans) {
        kofun.award(p.id, 'game').catch(() => {});
        if (winners.has(p.id) && humans.length + (r.cpu ? 1 : 0) > 1) kofun.award(p.id, 'win').catch(() => {});
      }
    });
  }
}
module.exports = { attach, winnersOf };
