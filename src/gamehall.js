// 一覧・対局画面で同じゲーム情報を使う。部屋への参加は従来の各ルートで判定する。
const gamesInfo = {
  haniwa: ['陣取り', '古墳を守り、仲間を増やせ', 'jade'],
  reversi: ['陣取り', '石を挟んでひっくり返す', 'jade'],
  gomoku: ['並べる', '縦・横・斜めに5つ', 'sand'],
  connect4: ['並べる', '落として4つつなぐ', 'blue'],
  chess: ['戦略', 'キングを追い詰める', 'violet'],
  checkers: ['戦略', '跳び越えて駒を取る', 'coral'],
  go: ['陣取り', '9路盤で陣地を争う', 'sand'],
  hasami: ['戦略', '歩で相手を挟む', 'coral'],
  mills: ['並べる', '3つそろえて石を取る', 'blue'],
  diamond: ['戦略', '星の反対側へ競走', 'violet'],
};
const others = [
  ['daily','毎日のパズル','数独・遺跡発掘','ひとり','sand','/daily'],
  ['puyo','ぷよ落とし','4つつなげて連鎖','パズル','violet','/games/puyo'],
  ['shogi','将棋・中将棋','持ち時間を選んで対局','戦略','sand','/shogi'],
  ['mawashi','回り将棋','盤を一周するすごろく','すごろく','coral','/games/mawashi'],
  ['yacht','ヨット','5つのサイコロで役作り','サイコロ','blue','/games/yacht'],
  ['mahjong','麻雀','4人で遊ぶ東風戦','東風戦','jade','/games/mahjong'],
];
function art(id) {
  const dots = (coords, radius = 9) => coords.map(([x,y,c]) =>
    `<circle cx="${x}" cy="${y}" r="${radius}" fill="${['#192b38','#fff9e8','#fe935e','#ffdf62','#6edfc0'][c]}"/>`).join('');
  const paths = {
    chess: '<path d="M15 55h35l-1-6H18zm5-11c2-11 14-10 12-21L16 35 9 29 24 12l8-1 2-7c18 9 18 28 13 40Z"/><circle cx="28" cy="17" r="2" fill="#fff"/>',
    connect4: dots([[14,41,2],[32,41,3],[50,41,2],[14,23,3],[32,23,2],[50,23,3]],8),
    checkers: '<path d="M6 9h52v46H6Z" fill="#fff1ce"/><path d="M6 9h26v23H6zm26 23h26v23H32z" fill="#914940"/>'+dots([[19,20,1],[45,43,0]]),
    daily: '<rect x="8" y="8" width="48" height="48" rx="7" fill="#fff6dc"/><path d="M24 8v48M40 8v48M8 24h48M8 40h48" stroke="currentColor" fill="none"/><path d="M10 10h12v12H10zm16 16h12v12H26zm16 16h12v12H42z"/>',
    puyo: dots([[20,40,2],[43,40,4],[32,20,3]],12),
    diamond: '<path d="m32 3 9 15h17L49 33l9 15H41l-9 14-9-14H6l9-15-9-15h17Z" fill="#fff3d0"/>'+dots([[32,19,2],[32,46,0],[20,39,0],[44,26,2]],5),
    yacht: '<rect x="9" y="9" width="46" height="46" rx="10" fill="#fff"/>'+dots([[20,20,0],[20,44,0],[44,20,0],[44,44,0],[32,32,2]],4),
    mahjong: '<rect x="13" y="4" width="38" height="56" rx="7" fill="#fff"/>'+dots([[32,17,2],[32,32,4],[32,47,0]],6),
    mills: '<path d="M8 8h48v48H8zm11 11h26v26H19zM8 32h11m26 0h11M32 8v11m0 26v11" fill="none" stroke="currentColor" stroke-width="2"/>'+dots([[8,8,0],[45,32,1],[32,56,0]],6),
  };
  const shogi = ['shogi','mawashi','hasami'].includes(id);
  const stones = id === 'reversi' ? dots([[21,21,1],[43,21,0],[21,43,0],[43,43,1]],10)
    : '<path d="M12 5v54M32 5v54M52 5v54M5 12h54M5 32h54M5 52h54" stroke="currentColor" opacity=".5"/>'+dots([[12,12,0],[32,32,0],[52,52,0],[12,32,1],[32,52,1]],8);
  return `<svg class="box-art" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">${shogi ? `<path fill="#ffe2a2" stroke="#8d542c" stroke-width="2" d="M32 5 50 13 57 57H7L14 13Z"/><text x="32" y="45" text-anchor="middle" font-size="28" font-weight="bold" fill="#48301a">${{shogi:'王',mawashi:'と',hasami:'歩'}[id]}</text>` : paths[id] || stones}</svg>`;
}
function hall(v, uid, services) {
  const { games, shogi, puyo, mahjong, yacht, mawashi } = services;
  const boards = games.GAMES;
  const mine = games.mineActive(uid);
  const groups = [
    [games,'/games/r/','ボードゲーム'], [shogi,'/shogi/','将棋'], [puyo,'/games/puyo/r/','ぷよ落とし'],
    [mawashi,'/games/mawashi/r/','回り将棋'], [mahjong,'/games/mahjong/','麻雀'], [yacht,'/games/yacht/r/','ヨット'],
  ];
  const rooms = groups.flatMap(([service, prefix, label]) => service.list().map(r => ({
    r, url: prefix + r.id, label: service === games ? boards[r.game].name : label,
    own: r.players.some(p => p?.id === uid),
  })));
  const active = rooms.filter(x => x.own && x.r.status !== 'done');
  const free = rooms.filter(x => !x.own && x.r.status === 'wait');
  const watching = rooms.filter(x => !x.own && x.r.status === 'play');
  const finished = rooms.filter(x => x.r.status === 'done');
  const row = ({ r, url, label }) => `<a class="room-line" href="${url}"><span><b>${v.esc(r.title || label)}</b><small>${v.esc(label)} ・ ${r.players.filter(Boolean).map(p => v.esc(p.name || 'CPU')).join(' / ')}</small></span>${v.icon('back')}</a>`;
  const block = (label, items) => items.length ? `<section class="room-set"><h2>${label} <small>${items.length}</small></h2>${items.map(row).join('')}</section>` : '';
  const tiles = Object.entries(gamesInfo).slice(1).map(([id,[tag,sub,color]]) => [id,boards[id].name,sub,tag,color]);
  tiles.splice(2, 0, ...others.slice(0,2));
  tiles.push(...others.slice(2));
  const gameLink = id => `/games?select=${id}#setup`;
  const tile = ([id,name,sub,tag,color,url]) => `<a class="game-box ${color}" data-kind="${!url || id === 'shogi' ? 'board' : ['daily','puyo'].includes(id) ? 'puzzle' : 'party'}" href="${url || gameLink(id)}"${url ? '' : ` data-pick="${id}"`}>
    <div>${art(id)}<small>${tag}</small></div><b>${v.esc(name)}</b><span>${sub}</span></a>`;
  const pick = Object.hasOwn(boards, services.select) ? services.select : 'haniwa';
  return `<div class="hall">
    <div class="hall-head"><h1>ゲーム</h1><a href="#rooms">部屋を見る${free.length ? ` (${free.length})` : ''}${v.icon('back')}</a></div>
    ${block('続きから遊ぶ', active)}
    <a class="hall-hero" href="${gameLink('haniwa')}" data-pick="haniwa">
      <small>kofun オリジナル</small><strong>はにわ陣取り</strong><span>古墳を守り、仲間を増やせ</span><b>遊ぶ${v.icon('back')}</b>
      <div class="hero-grid" aria-hidden="true">${Array.from({length:16},(_,i)=>`<i>${[1,4,9].includes(i) ? token(1) : [6,11,14].includes(i) ? token(2) : [5,10].includes(i) ? v.icon('mound') : ''}</i>`).join('')}</div>
    </a>
    <div class="hall-tabs" hidden>${[['all','すべて'],['board','ボード'],['puzzle','パズル'],['party','パーティ']].map(([key,label])=>`<button data-filter="${key}" aria-pressed="${key==='all'}">${label}</button>`).join('')}</div>
    <div class="game-shelf">${tiles.map(tile).join('')}</div>
    <section id="rooms"><h2>対戦ルーム</h2>
      ${free.length ? block('募集中',free) : '<p class="hint">募集中の部屋はありません。ゲームを選んでメンバーを募集できます。</p>'}
      ${block('観戦する', watching)}
      ${finished.length ? `<details><summary>終わった対局 (${finished.length})</summary>${finished.map(row).join('')}</details>` : ''}
    </section>
    <section id="setup" class="card">
      <h2>対戦の設定</h2>
      ${mine ? `<p>先に進行中のボードゲームを終えてください。</p><a class="button" href="/games/r/${mine.id}">対局に戻る</a>` : `
      <form method="post" action="/games" class="stack">
        <label>ゲーム<select name="game">${Object.values(boards).map(g=>`<option value="${g.id}" data-rules="${v.esc(g.desc)}"${g.id===pick?' selected':''}>${v.esc(g.name)}</option>`).join('')}</select></label>
        <p class="hint" data-rules-text>${v.esc(boards[pick].desc)}</p>
        <fieldset><legend>対戦相手</legend>${[['0','メンバーを募集'],['1','CPU・初級'],['2','CPU・中級'],['3','CPU・上級']].map(([key,name])=>`<label><input type="radio" name="cpu" value="${key}"${key==='2'?' checked':''}><span>${name}</span></label>`).join('')}</fieldset>
        <label>自分の手番<select name="side"><option value="first">先手</option><option value="second">後手</option><option value="random">おまかせ</option></select></label>
        <label>部屋の名前（任意）<input name="title" maxlength="30" placeholder="空欄ならゲーム名を使用"></label>
        <button data-begin>はじめる</button>
      </form>`}
    </section>
    <dialog aria-label="対戦の設定"><form method="dialog"><button aria-label="閉じる">×</button></form></dialog>
  </div><script defer src="/hall.js?v=${v.ASSET_VERSION}"></script>`;
}
function token(n) { return `<span class="clay clay-${n}"><i></i></span>`; }
module.exports = { hall };
