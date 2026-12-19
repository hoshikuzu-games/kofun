// プロフィールの飾り (Discord のアバターデコレーション・エフェクト・フレーム・ネームプレート風)
// CSS・SVG・canvas で描く。キーは英小文字のみ (class 名にそのまま使う)
const DECOR = {
  deco: { title: 'アイコンの飾り', note: 'プロフィールと投稿に表示されます。', items: [['', 'なし'], ['gold', '金の輪'], ['kofun', '古墳の緑'], ['sakura', '桜'], ['ocean', '海'], ['aurora', 'オーロラ'], ['flame', '炎'], ['neon', 'ネオン']] },
  fx: { title: 'プロフィールエフェクト', note: 'プロフィールの上部に、動く飾りが出ます。', items: [['', 'なし'], ['stars', '星くず'], ['snow', '雪'], ['petals', '花びら'], ['fireflies', '蛍'], ['bubbles', '泡']] },
  frame: { title: 'プロフィールフレーム', note: 'プロフィールのカードをふち取ります。', items: [['', 'なし'], ['gold', '金'], ['kofun', '古墳の緑'], ['double', '二重線'], ['neon', 'ネオン'], ['dots', 'ドット']] },
  plate: { title: 'ネームプレート', note: '名前の後ろに色の帯が付きます。', items: [['', 'なし'], ['kofun', '古墳'], ['sunset', '夕焼け'], ['ocean', '海'], ['night', '夜空'], ['sakura', '桜']] },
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
