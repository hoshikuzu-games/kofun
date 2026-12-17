// ティア表づくり: 画面の中だけで作って、画像にして保存・投稿する (サーバーには、投稿するときだけ送る)
module.exports = (app, { v, render }) => {
  app.get('/tierlist', (req, res) => {
    const b = (attr, label, cls = 'secondary') => `<button type="button" class="${cls}" ${attr}>${label}</button>`;
    render(req, res, 'ティア表', `
      <section class="tier" data-tier>
        <input class="tier-title" data-title maxlength="40" placeholder="タイトル (例: 好きなラーメンTier表)" aria-label="タイトル">
        <div class="tier-rows" data-rows></div>
        <div class="tier-row-tools">${b('data-add-tier', '段を追加')}${b('data-reset', '最初からやり直す')}</div>
        <p class="hint tier-help" data-help>画像か文字を追加して、動かしたいものをタップ → 入れたい段をタップ。パソコンならドラッグでも動かせます。段の名前と色もタップで変えられます。</p>
        <div class="tier-selbar" data-selbar hidden>
          <span data-selname>選択中</span>
          ${b('data-to-pool', '未配置に戻す')}${b('data-del-item', '削除', 'secondary danger')}
        </div>
        <div class="tier-pool" data-pool aria-label="未配置"></div>
        <div class="tier-add">
          <label class="button secondary">画像を追加<input type="file" accept="image/*" multiple data-files hidden></label>
          ${b('data-add-text', '文字を追加')}
        </div>
        <div class="tier-out">
          ${b('data-save', '画像を保存')}
          ${b('data-post', 'タイムラインに投稿', '')}
        </div>
        <p class="hint" data-status></p>
      </section>
      <script src="/tierlist.js?v=${v.ASSET_VERSION}" defer></script>`);
  });
};
