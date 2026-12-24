# storage

web-games の localStorage の安全な読み書きです。プライベートモード・容量いっぱい・保存の禁止などで localStorage が例外を投げても、壊れた JSON が入っていても、例外を外に出さず、保存されていないものとして動きます（保存できなくても遊べる）。

- 配り方は packages/cpu-level と同じ「コピーして同期」です。ゲームはビルドせずに配るので、各ゲームに写しを置きます。元はここの `src/safe-storage.js` だけです
- **保存の名前（キー）は、呼ぶ側が決める。** 保存済みの値が読めなくなるので、既存のゲームでは変えない

## 関数

| 関数 | 中身 |
|---|---|
| `loadJson(key, fallback = null)` | JSON を読む。キーがない・JSON が壊れている・localStorage が使えない（例外・未定義）ときは `fallback`。保存された `null` は `null` のまま返す |
| `saveJson(key, value)` | JSON にして書く。書けたら `true`、書けなければ `false`（循環参照など JSON にできない値も `false`）。`undefined` は、従来の `setItem(k, JSON.stringify(v))` と同じく文字列 `"undefined"` が書かれる |
| `loadText(key, fallback = null)` / `saveText(key, value)` | 文字列のまま読み書きする |
| `removeItem(key)` | 消す。消せたら `true`、使えなければ `false` |
| `notifyBrokenSave(message)` | 「続きから」を押して `load()` が `null` だったときの知らせを、画面の下に数秒出す（1.3.0 から）。呼んだあと、タイトルを描き直す |
| `guardStart(button, peek, run)` | 開始のボタン（1.4.0 から）。人が動かした遊びかけ（`peek()` の保存）があるときは、2回押すと `run` する。1回目で文が「やめて新しく？」に変わり、4秒たつか、ほかの所を押すと戻る |
| `saveStartSettings(key, settings)` / `loadStartSettings(key)` | 対局を始めたときの設定の控え（1.5.0 から）。結果の「もう一度」を同じ設定で始めるために使う。読みは、ない・壊れている・使えないときは `null`。書けなければ鍵を消して `false` |
| `hasProgress(saved)` | 人が1手でも動かした保存か（1.4.0 から）。CPU だけが動いた対局は `false` |
| `createSaveSlot(key, { validate, replay, isOver, persist })` | 「続きから」の保存の置き場（1.1.0 から）。`load()`・`peek()`・`save(game, extra)`・`clear()` を返す。下の「続きから」を見る |
| `hasReplayShape(saved)` | `createSaveSlot` の `validate` の既定。`players`・`options` があり、`commands` が配列 |

入出力は `test/safe-storage.test.js` で固定している。

## ゲームの中のファイル

```
games/<ゲーム>/
  storage.lock.json          同期の記録（版・場所・写しの sha256）
  public/js/
    safe-storage.js          本体の写し（同期で置く。手で直さない）
```

service worker（`sw.js`）のキャッシュの一覧には `js/safe-storage.js` を書いておきます。ゲームの `public/js/storage.js`（接頭辞を付ける薄い包み）とは別のファイルです。

## 使い方

```js
import { loadJson, saveJson, removeItem } from './safe-storage.js';

export function loadSavedGame() {
    try {
        const saved = loadJson(SAVE_KEY, null);
        if (!saved?.players) return null;
        return saved;
    } catch { return null; }
}
export const clearSavedGame = () => removeItem(SAVE_KEY);
```

## 「続きから」の保存（createSaveSlot）

ゲームの `game-controller.js` の `loadSavedGame`・`clearSavedGame`・`save()` を、これ1つで書く。

```js
const saveSlot = createSaveSlot(SAVE_KEY, {
    // validate は、形が特別なゲームだけ渡す（既定は hasReplayShape）
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});
export const loadSavedGame = () => saveSlot.load();
export const clearSavedGame = () => saveSlot.clear();
// save() の中：終わっていれば消し、途中なら game.persist() に level などを足して書く
saveSlot.save(this.game, { level: this.level });
```

- `load()`：保存がない・使えない・形が合わないときは `null`（形だけが合わない保存は消さない）。`replay` を渡していれば保存を再生してみて、**再生できなければ保存を `<key>.broken` へ移して `null`**（消さない。`.broken` は1世代だけで、次の壊れた保存で置き換わる。`.broken` に書けなければ元の鍵に残す）。壊れた保存でも「続きから」が落ちず、タイトルのボタンも出ない（ui.js の try/catch に頼らない）。終わっている保存を弾きたいときは、`replay` の中で投げる
- `peek()`：`load()` と同じだが再生しない（形の確かめだけ）。タイトルを描くたびに全部の手を再生したくないときは、ボタンを出すかを `peek()` で決め、「続きから」を押したときに `load()` する。`load()` が `null` なら再生できない保存なので、タイトルを描き直す（ボタンが消え、新しく始められる）
- `save(game, extra)`：`isOver(game)`（既定は `game.isOver()`。プロパティでも可）なら消し、途中なら `{ ...persist(game), ...extra }` を書く。保存が使えなくても例外は出ない。書けなければ（容量いっぱいなど）鍵を消してもう一度書き、それでもだめなら消したままにする（古い局面から再開させない）
- ゲームの画面は、タイトルでは `peekSavedGame()`（`peek()`）でボタンを出し、押されたら `loadSavedGame()`（`load()`）で読む。`null` なら `notifyBrokenSave()` を呼んでタイトルを描き直す
- 同じゲームを複数のタブで開いたときは、あとから書いたタブの保存が残る（後勝ち。タブどうしの調整はしない）
- 保存の名前（キー）は、既存のゲームでは変えない

## 置き換えの方針（#91 の②）

置き換えたのは、挙動が完全に同じになる単純な形だけ（`JSON.parse(localStorage.getItem(K) ?? 'null' | '{}')`、1文だけの `try { setItem/removeItem } catch {}`）。置き換え前後で、同じ入力（キーなし・正しい JSON・壊れた JSON・localStorage が例外を投げる・未定義）への出力と書き込みが一致することを、ゲームごとに確かめた。壊れた JSON のときの既定値が、キーなしのときと違うゲーム（`catch` で別の既定値を返すもの）は、置き換えていない。

## フォルダ構成

- `src/safe-storage.js`：本体
- `scripts/sync.mjs`：各ゲームへ本体をコピーし、写しが元と同じかを確かめる
- `test/`：テスト（Vitest）。読み書きの入出力と、同期のスクリプト
