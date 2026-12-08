# ポケモンいえるかな の共有図鑑（Issue #60）

合言葉で開く、みんなの全世代の図鑑。旧版（Google スプレッドシート版）の「みんなの部屋」のように、何日も何週間もかけて、知っている人がいつでも答えを足していく。オンラインの部屋（netplay の WebSocket）は、短い時間でそろって遊ぶ対戦のためのもので、ここには合わないので使わない。

```
画面（GitHub Pages）──GET /dex（開いている間 5〜10秒ごと）──▶ DexFunction ──▶ DexTable（DEX#合言葉。1年で消える）
                  ──POST /dex・/dex/answer・/dex/import──▶   （記録の HTTP API StatsApi に同居）
```

## 部品

| 何 | どこ |
| --- | --- |
| API（検証・先着・取り込み・上限） | `server/src/dex.js`（入口は `dex-handler.js`、保存は `dex-store.js`） |
| 画面とサーバーが共有する決まり（合言葉・名前・状態・間隔）と API の呼び方 | `games/pokemon-ierukana/public/js/shared-dex.js`（旧データの塊は `old-data.js` の `importChunks`） |
| 画面 | `games/pokemon-ierukana/public/js/main.js`（API の場所は `dex-config.js`。記録の API と同じ `resolveStatsUrl`） |
| リソース | `server/template.yaml`：`DexTable`・`DexFunction`・`GET /dex`・`POST /dex`・`POST /dex/answer`・`POST /dex/import`（HTTP API `StatsApi`。CORS も同じ） |
| 手元のサーバー | `npm run dev:online`（`scripts/dev-online.mjs`。同じポートの `/dex`、保存はメモリ） |
| テスト | `node --test scripts/dex.test.mjs`（サーバー）・`npm test -w games/pokemon-ierukana`（`test/shared-dex.test.js`） |

## API

| 要求 | 本文・クエリ | 返事 |
| --- | --- | --- |
| `GET /dex?code=<合言葉>[&since=<ミリ秒>]` | | `{ code, createdAt, updatedAt, count, importOpen, full, entries: [[番号, 回答者名, 時刻]] }`。since があれば、その15秒前より後に置かれた答えだけ（画面は番号で重ねて足す）。なければ 404 |
| `POST /dex` | `{}` | `{ code, key, createdAt }`。code は空いている3桁の番号。key は取り込みの鍵（作った端末だけが持つ）。全部使われていれば 409 |
| `POST /dex/answer` | `{ code, no, name }` | 置けたら `{ ok: true, entry }`、先に答えがあれば `{ ok: false, entry }`（先の答え） |
| `POST /dex/import` | `{ code, key, names, items: [[番号, 名前の位置, 時刻]] }` | `{ ok: true, added, already, invalid }`。鍵が違えば 403、ふつうの答えが入っていれば 409 |

## 決めたこと

- **合言葉**：3桁の数字（001〜999。000 は空や既定の値に見えるので使わない）。伝えやすさを優先した（オーナーの決定）。作るときは、001〜999 を無作為に並べ、使われていない番号に条件付きの PutItem（`attribute_not_exists(pk) OR expiresAt < 今`）で置く。空きが多いうちは1回で決まり、全部使われていたら 409 で「すべて使われています」と返す。期限を過ぎてまだ TTL で消えていない番号は、空きとして使い回す（読むときも見つからない扱い）。入力は全角数字・前後の空白を許し、1〜2桁は前を0で埋める。表示は常に3桁
- **開けるのは誰でも**：999通りしかないので、番号を順に試せば誰でも開ける（オーナーが了承済み）。開いた人にできるのは、正しい答え（図鑑にある番号）を空いたマスに足すことだけで、答えを消したり書き換えたりはできない。旧データの取り込み（大量の名前を入れられる操作）は、作った端末の鍵が要る
- **テーブルは新しく作る**（`DexTable`）：記録（`StatsTable`）の項目と混ぜない。図鑑は人が日をかけて埋めたものなので、スタックから外しても残す（`DeletionPolicy: Retain`）。関数（`DexFunction`）は、このテーブルの GetItem・PutItem・UpdateItem だけを持つ
- **1つの図鑑は1つの項目**：`DEX#<合言葉（3桁）>` に `{ code, createdAt, updatedAt, expiresAt, rev, plays, importKey, e }`。答えは map の `e` に「番号 → [回答者名, 時刻(ms), 置いた時刻(ms。取り込んだ答えだけ)]」。全1025匹に20文字（4バイトの字）の回答者名が付いても約115KB で、1件の上限 400KB に十分収まる（テストで確かめる）。ふつうの答えは約30バイトなので、実際は 1025匹で 30〜50KB
- **先着勝ち**：答えは、その番号がまだないこと（`attribute_not_exists(e.#no)`）を条件にした1回の UpdateItem で置く。同時に答えても、後の更新は条件で落ち、先の答えを返す。答えの時刻はサーバーの時刻（画面の時計は信じない）
- **期限**：`expiresAt` は最後の書き込みから1年（DynamoDB の TTL。消えるのは期限から数日以内）。読むだけでは延びない
- **入力の検証**（サーバー）：合言葉の形、図鑑番号は 1〜1025 の整数、名前は制御文字・向きを変える文字・ゼロ幅の文字を除いて1〜20文字、本文は16,000文字まで。取り込みの塊は回答者名1〜32個・回答1〜200件で、1件ずつの番号・名前の位置・時刻（2100年より前）を確かめ、不正は数えて飛ばす
- **書き込みの上限**：IP ごと（IP はそのまま置かず、期間ごとに hash した印）に、答えと取り込みの塊は1時間に1200回、図鑑を作るのは1日10個（全体で1日500個）。超えたら 429。API Gateway でも、書き込みのルートごとに毎秒5・瞬間10（`DexWriteThrottling*`）。読むほう（`GET /dex`）はステージの既定（毎秒10・瞬間20）
- **ほかの人の答えを知る**：開いている間、画面が `GET /dex?since=` を5秒ごとに呼ぶ（2分変わらなければ10秒ごと、タブが隠れている間は止め、戻ったらすぐ読む、失敗が続けば最大60秒）。WebSocket は使わない。差分は「since の15秒前より後に置かれた答え」で、同じ時刻の書き込みを取りこぼさない（重なって届いた答えは、画面が番号で捨てる）
- **旧データの取り込み**：「旧データから作る」で新しい図鑑を作った端末だけが、ふつうの答えが1つも入る前だけ取り込める。作ったときにサーバーが鍵（16バイトの乱数）を返し、端末が `ierukana.dexKeys` に持つ。サーバーは hash だけを置く。合言葉は人に渡すもので、誰でも試せば開けるので、合言葉だけで知らない人が大量の名前を流し込めないようにした。ふつうの答えのあとに混ぜると先着の順が崩れるので、旧版の図鑑を土台にして、その上にみんなが足していく形にした
  - 150件ずつの塊（1024件で7回）を1つずつ送る。サーバーは読んでから、読んだ版（`rev`）のままで鍵が合い、ふつうの答えがない（`plays = 0`）ことを条件に、新しい番号だけをまとめて置く（式は 4KB まで。200件でも約3.6KB）。重なったら読み直して3回まで
  - 途中で止まっても、もう一度同じデータを送れば残りが入る（入った分は重複として数える）

## 配備（ユーザーが行う）

`server/template.yaml` と `server/src/` が変わるので、スタック `web-games-online` を更新する。main への push で `deploy-server.yml` が動くか、手元で：

```sh
cd /Users/kazuki.yoshida/MyProjects/web-games && \
  npm run deploy:server
```

- 新しく作るもの：テーブル `web-games-online-DexTable-*`・関数 `web-games-online-DexFunction-*`・ルート4つ・ステージのルートごとの上限。デプロイ用のロール `web-games-cfn-deploy` は `web-games-online-*` の名前のテーブル・関数・ロールを作れるので、**IAM の変更はいらない**（feedback と同じ）
- 画面の接続先は記録の API と同じ（`user-stats.js` の `DEPLOYED_STATS_URL`）なので、URL を書き足す作業はない
- 配備するまでは、公開したページで「共有図鑑」を押しても `/dex` が 404 になり、開けない・作れない（ひとり用は今までどおり）
- 前のオンラインの部屋（`?game=pokemon-ierukana`）は、配備するとサーバーから消える。残っていた部屋は TTL で消える

動作確認：公開したページで「共有図鑑」→名前→「新しく作る」→1匹答える→別の端末（か別のブラウザ）で合言葉を開くと、その答えが名前つきで見え、そちらの答えが数秒で戻ってくる。
