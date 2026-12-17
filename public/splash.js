// 起動画面を出すか決める (ページの表示より前に動く)。
// このタブ/アプリで最初に開いたときだけ出す。アプリを落として開き直すと sessionStorage が空になるので、また出る。
try {
  if (sessionStorage.getItem('kofun:launched')) document.documentElement.classList.add('nosplash');
  else sessionStorage.setItem('kofun:launched', '1');
} catch (e) { /* 保存できない端末では、毎回出す */ }
