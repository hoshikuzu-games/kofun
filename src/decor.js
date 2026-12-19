// プロフィールの飾り (Discord のアバターデコレーション・エフェクト・フレーム・ネームプレート風)
// 3D 表示では three.js (client/*.js) で描き、2D 表示では CSS で描く。キーは英小文字のみ (class 名にそのまま使う)
const DECOR = {
  deco: { title: 'アイコンの飾り', note: 'アイコンのまわりに、宝飾品のような輪を付けます。', items: [['', 'なし'], ['gold', '金の撚り輪'], ['kofun', '翡翠の璧'], ['sakura', '桜'], ['ocean', '水の輪'], ['aurora', 'チタン'], ['flame', '炎'], ['neon', 'ネオン'],
    ['pearl', '真珠'], ['chain', '金の鎖'], ['wood', '木の輪'], ['maple', '紅葉の輪'], ['laurel', '月桂冠'], ['magatama', '勾玉'], ['ice', '氷の結晶'], ['mirror', '銅鏡'], ['butterfly', '蝶'], ['gems', '宝石'], ['thunder', '雷'], ['planet', '惑星の環'], ['halo', '天使の輪'], ['diamond', 'ダイヤモンド'], ['crown', '王冠']] },
  fx: { title: 'プロフィールエフェクト', note: 'プロフィールの上部に、動く景色が出ます。', items: [['', 'なし'], ['stars', '天の川'], ['snow', '雪の森'], ['petals', '桜吹雪'], ['fireflies', '蛍'], ['bubbles', '水の中'],
    ['clouds', '夕焼け雲'], ['maple', '紅葉の森'], ['rain', '雨の窓'], ['lanterns', '灯籠'], ['sparkle', '金のきらめき'], ['aurora', 'オーロラ'], ['fireworks', '花火']] },
  frame: { title: 'プロフィールフレーム', note: 'プロフィールのカードをふち取ります。', items: [['', 'なし'], ['gold', '金'], ['kofun', '古墳の緑'], ['double', '二重線'], ['neon', 'ネオン'], ['dots', 'ドット']] },
  plate: { title: 'ネームプレート', note: '名前の後ろに、金属や石の板が付きます。', items: [['', 'なし'], ['kofun', '石碑'], ['wood', '胡桃の木'], ['sunset', '七宝'], ['ocean', '青いガラス'], ['night', 'ラピスラズリ'], ['sakura', '桜の螺鈿'],
    ['copper', '銅'], ['silver', '銀'], ['marble', '大理石'], ['carbon', 'カーボン'], ['hisui', '翡翠'], ['lacquer', '漆と蒔絵'], ['neon', 'ネオン'], ['crystal', '水晶'], ['gold', '金']] },
};
// 各セットのパーツは単体でも選択できる。
const sets = [
  ['jade', '翡翠の勾玉', '光の森', '青銅鏡', '深緑'],
  ['luna', '月夜', '星降る夜', '月の軌道', '瑠璃'],
  ['maplefall', '紅葉', '舞う紅葉', '金箔', '朱漆'],
];
for (const [key, ...names] of sets) {
  ['deco', 'fx', 'frame', 'plate'].forEach((kind, i) => DECOR[kind].items.push([key, names[i]]));
}
const valid = (kind, key) => DECOR[kind].items.some(([k]) => k === key);
// 画面に出すときの class 名用。知らないキーは空にする
const pick = (kind, key) => (key && valid(kind, String(key)) ? String(key) : '');
module.exports = { DECOR, valid, pick, sets };
