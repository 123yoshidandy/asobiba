# pwa

web-games の PWA（ホーム画面に置いて、オフラインでも開ける）の共通の部品です。

- `src/sw-core.js`：service worker の本体（ネットワークを先に使い、つながらないときだけキャッシュ。字体はキャッシュを先に使う）
- オフラインと弱い電波（1.5.0・#256）：
  - ページ（HTML）は、URL の `?` 以降を外してしまう（招待の `?room=` ごとに古い HTML が残り、新しい JS と混ざるのを防ぐ）。`./` と index.html は一緒に新しくする。前の版が `?` 付きで入れたページは、activate で消す
  - 取り出すときは、まず URL が同じもの、なければ `?` 以降を無視して探す
  - ページの返事が4秒かかり、しまったページがあれば、それを返す。その画面が読むファイルもしまったものを先に使い、遅れて届いたページは入れない（古い HTML と新しい JS を混ぜない）。画面の id（`resultingClientId`）がないブラウザでは、時間では切り替えない
  - 保存は `event.waitUntil` で待つ
- `src/pwa.js`・`src/pwa.mjs`：画面の側の手伝い（`registerServiceWorker()`・`preventZoom()`。読み込むとタッチの CSS も入る）。普通の `<script>` で読むと `window.Pwa`、ES モジュールからは `pwa.mjs`
- 要望・不具合のダイアログ（1.1.0・#120）：`pwa.js` を読むと、`a.feedback-link` のクリックを拾い、ページを移らずに、ゲームの上のダイアログ（`<dialog>`＋iframe。`../feedback/?game=<名前>&embed=1`）で開く。`Pwa.openFeedback(url)` で JS からも開ける（mine-blocks）。修飾キー付き・中クリックは、ふだんどおり新しいタブ。送れたら（ページが postMessage する）自動で閉じる
- タッチの CSS（1.3.0・#154・#155・#160）：`pwa.js` を読むと、`<head>` の先頭に `<style id="pwa-touch-style">` を自動で入れる（ゲームの側の呼び出しは要らない。`Pwa.touchStyle` で中身が見える）
  - `:where(*) { touch-action: manipulation }`：ダブルタップの拡大を止める。詳しさ 0 なので、ゲームの CSS の `touch-action`（`none`・`pan-x pan-y` など）が優先する
  - `:where(html) { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none }`：長押しで文字・ボタン・盤面が選択状態にならず、コピーのメニューも出ない。**iOS Safari は接頭辞なしの `user-select` を無視する版がある**ので、接頭辞付きが要る（以前は全ゲームが接頭辞なしだけで、iOS で選択状態になっていた）
  - 選べるままにする要素：`input`・`textarea`・`[contenteditable]`・`.selectable`・`[data-selectable]`・`.share-text`・`.share-url`。コピーさせたい文字には `class="selectable"` を付ける
  - 指で触る端末（`pointer: coarse`）では、長押しの `contextmenu` も止める（選べる要素の中は除く）。マウスの右クリックは止めない
  - viewport の `user-scalable=no` は、docs/standards.md の no-zoom（必須）のとおり残す。iOS は無視するが、Android の Chrome などでは効く。ピンチの拡大は、`html` の `touch-action: pan-x pan-y` と `preventZoom()` の `gesturestart` で止める（方針は前から変えていない）
- 「最近遊んだゲーム」の印（1.4.0・#173）：`pwa.js` を読むと、タイトル画面（`#screen-title`・`#title-screen`・`#screen-setup`・`#topScreen`・`.title-screen` のどれか）が見えている状態から見えなくなったとき（始める・続きから）に、端末の `portal.recent` へ `{ game, at }` を書く（`Pwa.markPlayStarted(game)`。ゲーム名はページの場所 `…/<ゲーム>/` から）。入口のページは、一覧でゲームを開いただけでは印を付けず、この印を読む（scripts/portal/recent.js）。ゲームの側の呼び出しは要らない。タイトル画面の要素がない画面（上の ID・class を使わないもの）には付かない
- 結果の窓の押し間違いを防ぐ（1.6.0・#308）：`pwa.js` を読むと、`dialog[id*="result"]` と `[data-result-guard]` の窓が開いて 400ms の間は、窓の中の click を捨てる（背景を押して閉じるのも止まる）。見た目は変えない（disabled にしない）。キーボード（Escape・Enter・Space）とプログラムからの `click()` はそのまま。開いたままの描き直しでは待ちは延びない。id に result を含まない窓・`<dialog>` でない窓は、窓の要素に `data-result-guard` を付ける
- 「一覧に戻る」ボタンのロゴ（1.2.0）：`src/asobiba-logo.svg`（あそびばのアイコン。元は `scripts/portal/icons/favicon.svg` と同じ絵で、橙の角丸に白の「遊」）。各ゲームの `public/js/asobiba-logo.svg` に写り、`.portal-link` が `<img class="portal-logo" src="js/asobiba-logo.svg" alt="" width="32" height="32">` で読む。sw.js の PRECACHE にも入る（precache.mjs が js/ の下の SVG も拾う）。ロゴを変えるときは、ここの SVG を直して全ゲームに同期し、precache を作り直す
- 配り方は packages/clock・packages/random と同じ「コピーして同期」です。元はここの `src/` だけで、ゲームごとの違いは sw.js の設定（キャッシュの名前と、先に読むファイルの一覧）だけです

## ゲームの中のファイル

```
games/<ゲーム>/
  pwa.lock.json              同期の記録（版・場所・写しの sha256）
  public/
    sw.js                    このゲームの設定だけ（下）
    js/sw-core.js            service worker の本体の写し（手で直さない）
    js/pwa.js・js/pwa.mjs    画面の側の手伝いの写し（手で直さない）
    js/asobiba-logo.svg      「一覧に戻る」ボタンのロゴの写し（手で直さない）
```

sw.js は、設定を書いてから本体を読みます。`CACHE_PREFIX`・`FONT_HOSTS` は本体が決めるので、sw.js には書きません（同じ名前を2度宣言すると、本体の読み込みが失敗します）。

```js
// オフラインでも開けるようにする service worker（中身は packages/pwa の js/sw-core.js。ここにはこのゲームの設定だけを書く）
const CACHE = 'azul-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', ..., 'js/main.js',
    'js/pwa.js', 'js/pwa.mjs', 'js/sw-core.js'
];
importScripts('js/sw-core.js');
```

画面の側（ES モジュールのゲームの main.js）:

```js
import { preventZoom, registerServiceWorker } from './pwa.mjs';
preventZoom();
registerServiceWorker();
```

普通の `<script>` で読むゲーム（mine-blocks）は、`<script src="js/pwa.js"></script>` を読んでから `Pwa.preventZoom()`・`Pwa.registerServiceWorker()`。

## 前の sw.js から移すとき（キャッシュの名前は変えない）

- `CACHE` は前のまま（`<ゲーム>-v1`）にします。名前を変えると、activate で前の版のキャッシュが消え、前の版がページから受け取って入れた分（字体など）がなくなって、かえってオフラインに弱くなります
- 今ホーム画面から使っている人は、次のように切り替わります
  1. 次にページを開いたとき、ブラウザが sw.js を取り直し、中身が変わったので新しい service worker を入れる（このとき js/sw-core.js も読み、登録に一緒にしまう）
  2. install で PRECACHE を同じ名前のキャッシュに入れ直す（前の分は上書きか、そのまま残る）。`skipWaiting` で待たずに動き出す
  3. activate で `clients.claim` し、開いているページも新しい service worker が受け持つ。同じ名前のキャッシュは消さない
- 写しの js/sw-core.js だけを直したとき：`registerServiceWorker()` は `updateViaCache: 'none'` で登録するので、ブラウザは sw.js と一緒に sw-core.js も HTTP のキャッシュを通さずに確かめ、変わっていれば入れ替えます。前の登録の仕方（`updateViaCache` なし）のままのゲームでも、importScripts のファイルは HTTP のキャッシュの期限（GitHub Pages は10分）が過ぎれば確かめ直されます
- ヘッドレス Chrome で、前の sw.js が受け持っていたページが新しい sw.js に切り替わり、読み直しとオフラインでも開けることを確かめた（pilot の4本）

## 同期

```bash
node packages/pwa/scripts/sync.mjs <ゲーム>          # games/<ゲーム>/public/js に写し、pwa.lock.json を置く
node packages/pwa/scripts/sync.mjs check <ゲーム>    # 写しが手で直されていないか、本体と同じかを確かめる
node packages/pwa/scripts/sync.mjs check --all       # pwa.lock.json を持つゲームをすべて確かめる（CI の test.yml でも流す）
```

- 写しが手で直されていたら、同期は止まります（`--force` で上書き）。直しは packages/pwa に移してから同期します
- 写しの先頭には「packages/pwa <版> からコピーしたファイル」の1行が入ります。版を上げたら、写しを持つゲームを同期し直します
- packages/pwa を変えると、写しを持つゲームのテストも流れます（`scripts/changed-games.mjs` の `COPIED_PACKAGES`）
- 判定（`scripts/standards.mjs`・`scripts/check-games.mjs`）は、sw.js が importScripts で読む本体も合わせて読みます。写しはゲームのコードに数えないので、sw-register・no-zoom はゲームの `registerServiceWorker(`・`preventZoom(` の呼び出しで見ます

## 先に読むファイルの一覧（PRECACHE）を作り直す

```bash
node packages/pwa/tools/precache.mjs games/<ゲーム>            # games/<ゲーム>/public/sw.js の PRECACHE を、public/ の中のファイルから作り直す
node packages/pwa/tools/precache.mjs games/<ゲーム> --check    # 書き換えず、食い違えば終了コード1
```

- 一覧は、`public/` の直下のページ・manifest・アイコン（png・svg）、`css/` の下の CSS、`js/` の下の JS すべて（netplay-kit・音・pwa の写しを含む）、`data/` の下の JSON。ファイルを足したり、部品を同期したりしたら作り直す
- 書き換えるのは `const PRECACHE = [ ... ];` の中だけ。`CACHE` の名前と `importScripts` には触らない
- `scripts/check-games.mjs` が、全ゲームの sw.js の PRECACHE が public/ の実際のファイルと合っているか（足りない・余計）を確かめる（並びと書き方は見ない）。CI の test.yml が流す
- パズルのゲームの `npm run sw` は、puzzle-kit の `tools/precache.mjs`（このツールを呼ぶだけ）を流す。ツールの本体は packages/pwa に置く（ゲームには写さない）

## 開発

```bash
npm test -w packages/pwa      # 同期のスクリプトと、sw-core.js の振る舞い（偽の caches・fetch で動かす）、precache のツール
```
