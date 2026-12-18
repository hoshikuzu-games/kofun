// プロフィールの飾り (Discord のアバターデコレーション・エフェクト・フレーム・ネームプレート風)
// 画像は使わず、CSS だけで描く。キーは英小文字のみ (class 名にそのまま使う)
const DECOR = {
  deco: { title: 'アイコンの飾り', note: 'アイコンのまわりに輪を付けます。', items: [['', 'なし'], ['gold', '金の輪'], ['kofun', '古墳の緑'], ['sakura', '桜'], ['ocean', '海'], ['aurora', 'オーロラ'], ['flame', '炎'], ['neon', 'ネオン']] },
  fx: { title: 'プロフィールエフェクト', note: 'プロフィールの上部に、動く飾りが出ます。', items: [['', 'なし'], ['stars', '星くず'], ['snow', '雪'], ['petals', '花びら'], ['fireflies', '蛍'], ['bubbles', '泡']] },
  frame: { title: 'プロフィールフレーム', note: 'プロフィールのカードをふち取ります。', items: [['', 'なし'], ['gold', '金'], ['kofun', '古墳の緑'], ['double', '二重線'], ['neon', 'ネオン'], ['dots', 'ドット']] },
  plate: { title: 'ネームプレート', note: '名前の後ろに色の帯が付きます。', items: [['', 'なし'], ['kofun', '古墳'], ['sunset', '夕焼け'], ['ocean', '海'], ['night', '夜空'], ['sakura', '桜']] },
};
const valid = (kind, key) => DECOR[kind].items.some(([k]) => k === key);
// 画面に出すときの class 名用。知らないキーは空にする
const pick = (kind, key) => (key && valid(kind, String(key)) ? String(key) : '');
module.exports = { DECOR, valid, pick };
