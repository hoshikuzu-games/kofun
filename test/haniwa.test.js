const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../src/games/haniwa');
const { createGameRooms, matchMove } = require('../src/gamerooms');

test('はにわ陣取り：増殖・ジャンプ・古墳の加点・周囲の反転', () => {
  const s = game.init();
  assert.equal(matchMove(game, s, { f:[0,0], t:[3,0] }), null);
  assert.equal(matchMove(game, s, { f:[0,5], t:[1,4] }), null);
  const a = game.apply(s,{ f:[0,0], t:[1,1] });
  assert.deepEqual(a.points,[5,2]);
  assert.equal(a.board[0][0],1);
  assert.equal(s.board[1][1],0);
  const b = game.apply(a,{ f:[5,0], t:[3,1] });
  assert.equal(b.board[0][5],0);
  const c = game.apply(b,{ f:[1,1], t:[2,1] });
  assert.equal(c.board[1][3],1);
  assert.deepEqual(c.points,[7,1]);
  assert.equal(c.left,37);
});
test('はにわ陣取り：各難易度で40手以内に決着し、得点で判定する', () => {
  for (const level of [1,2,3]) {
    let s = game.init();
    while (!game.result(s)) {
      assert.ok(s.left > 0);
      const m = game.cpu(s,level);
      assert.ok(matchMove(game,s,m));
      s = game.apply(s,m);
    }
    const [a,b] = s.points;
    assert.equal(game.result(s).winner, a === b ? null : a > b ? 0 : 1);
  }
});
test('はにわ陣取り：対人戦・観戦・最終手の報酬通知は一度だけ', () => {
  const rooms = createGameRooms();
  const r = rooms.create({id:1}, 'haniwa', '古墳', 'first');
  assert.equal(rooms.join(r,{id:2}),null);
  assert.equal(rooms.view(r,3).legal,undefined);
  let ends=0;
  rooms.setOnEnd(()=>ends++);
  r.state.left=1;
  const m = {f:[0,0], t:[1,1]};
  assert.ok(rooms.move(r,3,m));
  assert.equal(rooms.move(r,1,m),null);
  assert.equal(r.result.winner,0);
  assert.ok(rooms.move(r,1,m));
  assert.equal(ends,1);
});
