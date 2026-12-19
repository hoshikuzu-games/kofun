(() => {
  const hub = document.querySelector('.hall');
  if (!hub) return;
  const tabs = hub.querySelector('.hall-tabs');
  tabs.hidden = false;
  tabs.addEventListener('click', e => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', tab === btn);
    for (const tile of hub.querySelectorAll('[data-kind]')) {
      tile.hidden = btn.dataset.filter !== 'all' && !tile.dataset.kind.split(' ').includes(btn.dataset.filter);
    }
  });
  const dialog = hub.querySelector('dialog');
  if (!dialog.showModal) return;
  const panel = hub.querySelector('#setup');
  dialog.append(panel);
  const game = panel.querySelector('select[name=game]');
  function refresh() {
    if (!game) return;
    panel.querySelector('[data-rules-text]').textContent = game.selectedOptions[0].dataset.rules;
    const online = panel.querySelector('[name=cpu]:checked').value === '0';
    panel.querySelector('[data-begin]').textContent = online ? 'メンバーを募集する' : 'CPUと対戦する';
  }
  panel.addEventListener('change', refresh);
  const show = id => {
    if (game && [...game.options].some(o => o.value === id)) game.value = id;
    refresh();
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  hub.addEventListener('click', e => {
    const link = e.target.closest('[data-pick]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    show(link.dataset.pick);
  });
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });
  const selected = new URLSearchParams(location.search).get('select');
  if (selected) show(selected);
})();
