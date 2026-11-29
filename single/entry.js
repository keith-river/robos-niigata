// 単体HTML版の入り口。読み込み順が大事：データ(globals) → 偽サーバ(local.js が window.io を用意) → 画面(main.js)
// import は先に全部評価されるため、window への代入は別モジュール(globals.js)に分けている。
import './globals.js';
import './local.js';
import '../public/main.js';
