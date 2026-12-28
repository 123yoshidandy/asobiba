# カードの表

`index.js` の `CARDS`（番号 → 定義）と `DECKS`（選べるデッキ）を、画面・CPU・オンラインで使います。

| 項目 | 中身 |
| --- | --- |
| `type`・`name`・`work`・`color` | 種類（`character`・`field`・`event`）・名前・作品の区分（1つのデッキは1区分だけ）・色 |
| `need`・`ap`・`bp`・`energy`・`traits` | 必要エナジー・消費 AP・BP・発生エナジー・特徴 |
| `img` | 絵の URL（公式サイトの画像。リポジトリには置かない。読めなければ文字の札になる） |
| `trigger` | `get`・`draw`・`active`・`raid`・`special`・`final`・`colorGreen` |
| `keywords` | `impact`・`impactPlus`・`impactNull`・`damage`・`sniper`・`attacks`・`blocks`・`step` |
| `raid` | `{ name }` か `{ trait }`（重ねる相手） |
| `enterActive` | アクティブで場に出る |
| `aura` | 常時の効果 `{ when, energy か bp か keywords }` の配列。状態には書かず、その場で計算する |
| `main` | 起動メイン `{ rest, once, steps }`。`rest` はレストにして払う、`once` はターン1回 |
| `onPlay`・`onLeave`・`effect` | 手順の配列（登場時・退場時・イベント） |

`when` は `{ self: 'active' }`・`{ energyAtLeast }`（BP の計算だけ）・`{ bpAtLeast }`（キーワードの計算だけ）・`{ ally: 名前 }`。手順の `if` にも同じ形を書けます。

手順（`op`）。選ぶものがなければ、何もせず次へ進みます。`upTo` があれば、選ばないこともできます。

| op | 中身 |
| --- | --- |
| `draw` | `n` 枚引く |
| `boost` | 1体を選び、このターン `bp`・`keywords`・`impactPlus`・`unblockableBelow` を付ける。`side`・`area`・`other`・`minBp` で範囲を決める。`same` は直前と同じキャラ |
| `boostAll`・`gain` | 今いる自分のキャラ全部（`trait` でしぼる）・自分自身に付ける |
| `retire`・`bounce` | 相手のフロント1体を退場・手札へ。`maxBp` は数か `allyMax`・`otherAllyMax` |
| `returnAlly` | `maxNeed` 以下の自分のほかのキャラを手札へ |
| `readyAp` | AP を `n` 枚まで戻す |
| `look`・`peek` | 上から `n` 枚見て手札に加える・上の1枚を上か下に置く |
| `recover`・`drop` | 場外から手札へ・手札を場外へ |
| `selfEnergy`・`retireSelfAtMainEnd` | このターンの発生エナジー・メインの終わりに退場 |
