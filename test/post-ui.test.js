const test = require('node:test');
const assert = require('node:assert/strict');
const views = require('../src/views');
const { localize } = require('../src/skin');

test('初期アイコンは同じユーザーで共通、画像を設定した人には元の画像を表示', () => {
  const user = {username:'sora'};
  const url = views.haniwaAvatar(user.username);
  assert.match(url,/^\/haniwa-avatar\.svg\?v=3#a[0-4]$/);
  for (const size of ['tiny','small','','big']) assert.ok(views.avatar(user,size).includes(url));
  assert.ok(!views.haniwaAvatar('" onerror="').includes('"'));
  assert.match(views.avatar({...user,avatar_media_id:19}),/src="\/m\/19"/);
});

test('いいねの図柄は古墳・通常・Helsinkiの設定に従う', () => {
  const heart = views.icon('heart');
  assert.match(localize(heart,false), /mound-core/);
  assert.equal(localize(heart,false,true),heart);
  assert.notEqual(localize(heart,true),heart);
  assert.doesNotMatch(localize(heart,true), /mound-core/);
});
