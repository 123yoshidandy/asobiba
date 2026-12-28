# netplay-kit

web-games のオンライン対戦のあるゲームに共通の、オンライン対戦の部屋の仕組み（版は `package.json` の `version`、今は 1.44.0）。全体の構成と決まりは [docs/online.md](../../docs/online.md)。この README は、部品そのものの仕様（ゲームの定義・`ctx`・メッセージ・NetplayClient・同期）を書く。

- 部屋の作成・参加・再接続・退出・ホストの引き継ぎ・開始・再戦・CPU・スタンプ・接続の生存確認を、ゲームに共通の部品として持つ
- ゲームの中身は「ゲームの定義」として外から差し込む（共通部品からゲームのコードは import しない）
- サーバーは全ゲームで1つ（スタック `web-games-online`）。直下の `server/src/handler.js` が `createRouter({ loadGame })` で、つながったゲームの `games/<名前>/server/src/game-definition.js` を直接読む
- サーバー側は、npm workspaces の `netplay-kit/server/*.js` として import する（写しは持たない）。画面側だけは、ビルドの仕組みがないので、各ゲームの `public/js/netplay/` に写す（「同期」の節）

## フォルダ構成

- `server/`: サーバー側（ゲームは `netplay-kit/server/<ファイル>` として import する）
  - `room-service.js`: 部屋の処理（ゲームに共通の部分）。`GameError` もここ
  - `router.js`: `createRouter({ loadGame })` で、1つの Lambda に全ゲームをまとめる入口を作る（`?game=` で選ぶ。直下の `server/src/handler.js` が使う）
  - `handler.js`: `createHandler(ゲームの定義, { keyPrefix })`（1ゲームだけの入口）と、全ゲーム共通の `createUnifiedHandler`
  - `dynamo-store.js` / `memory-store.js`: DynamoDB／メモリへの保存
  - `dev-server.js`: `startMultiDevServer({ load })` は1つのポートで全ゲーム（`?game=` で選ぶ。直下の `npm run dev:online` が使う）。`startDevServer(ゲームの定義)` は1ゲームだけ
  - `game-name.js`: `?game=` で受け付けるゲームの名前の形
  - `level-settings.js`: `levelSettings(normalizeLevel, { key, base })`。部屋の設定に CPU の強さを足す（「CPU の強さの設定」の節）
  - `cpu-takes-over.js`: `cpuTakesOver({ isOver, cpuLevel })`。抜けた席を CPU が引き継ぐ `onPlayerGone` を作る（「CPU の引き継ぎ」の節）
  - `stats.js` / `dynamo-stats-store.js` / `stats-handler.js` / `play-history.js`: 利用者ごとの記録・履歴・お気に入り（「利用者ごとの記録」の節）
  - `testing.js`: テストの道具（メモリの保存先、時刻・乱数の固定、N人分の接続）
  - `random.js`: `testing.js` が使う乱数（中身は packages/random の本体）
- `client/`: 画面側（各ゲームの `public/js/netplay/` に写す。`public/js` がなければ `js/netplay/`）
  - `netplay-client.js`: 本体（普通の `<script>` で読むと `window.NetplayClient` になる）
  - `netplay-client.mjs`: ES モジュールから使うための入口
  - `netplay-lobby.js`: 入口とロビーの画面（`NetplayLobby`）と、ローカル対戦と同じ形のコントローラー（`OnlineGameController`）。ES モジュール
  - `user-stats.js`: 利用者ごとの記録の画面側（ログイン・結果の待ち行列と送り直し・記録の読み込み）と、CPU の強さの勧め
- `examples/`: 3つの型のサンプルゲーム（テストに使う。コピーはしない）
  - `turn-game.js`: ①サーバーがゲームを進める型（dominion・lucky-numbers）
  - `relay-game.js`: ②中継の型（panel-de-pon）
  - `race-game.js`: ③早解きの型（mine-blocks）
  - `web/index.html` / `e2e.mjs`: 最小の画面と、ヘッドレス Chrome での通し試験の例
- `tools/chrome.mjs`: 通し試験の道具（ヘッドレス Chrome を DevTools Protocol で操作する。コピーはしない）
- `template/template.yaml`: ゲームを単独のスタックで配備するときの AWS SAM のテンプレートの見本（web-games の今のスタックは、直下の `server/template.yaml`。同期はしない）
- `template/github-oidc.yaml` / `github-deploy.yaml`: GitHub Actions から自動デプロイするための設定（アカウントに1つの OIDC プロバイダと、デプロイ用のロール。同期はしない）
- `scripts/sync.mjs`: 各ゲームへの画面側の同期と確認
- `scripts/setup-github-deploy.sh`: 自動デプロイの用意（ロールのスタック `web-games-github-deploy` と Secret）
- `test/`: テスト（Vitest。web-games の直下で `npm test -w packages/netplay-kit`）

## ゲームの定義

各ゲームは、次の形のオブジェクトを `games/<名前>/server/src/game-definition.js` に書き、`export default` する。サーバー（`createRouter` の `loadGame`）と、手元のテスト用サーバー（`startMultiDevServer`）が、これを直接読む。`createHandler(定義, { keyPrefix })`（1ゲームだけを受け持つ入口）は、前からの7本の個別デプロイ用の `server/src/handler.js` だけが使う。省略した項目は既定値になる。

```js
import { GameError } from 'netplay-kit/server/room-service.js';
import Game from '../../public/js/game.js'; // ゲームのコードは、ゲームの側で import する

export default {
    minPlayers: 2,            // 開始に必要な人数（既定 2）
    minHumans: 2,             // 開始に必要な人間の数（既定 2。CPU は人数合わせで、人間1人＋CPU では始められない。ひとり用の同時競争などは 1 を宣言する。「開始に必要な人間の数」の節を参照）
    maxPlayers: 4,            // 部屋に入れる人数（既定 4）
    maxPlayersFor: (settings) => 4, // 部屋の設定で人数の上限が変わるときだけ書く（maxPlayers 以下の人数を返す。参加・CPU の追加・公開の部屋の一覧に使う）
    joinMidGame: false,       // 対戦中に新しい人が参加できるか（token での再接続は、これと関係なくいつでもできる）
    allowCpu: false,          // ロビーで CPU を足せるか
    rematch: 'host',          // 'host'：ホストが「開始」で始める / 'ready'：全員が「もう1回」を押したら始まる（ホストの「開始」も使える）
    stamps: ['👍', '😮'],     // 送れるスタンプの種類
    maxNameLength: 12,
    roomTtlSeconds: 172800,   // 部屋は最後の操作からこの秒数で消える（既定 2日）
    maxCpuSteps: 1000,        // CPU が止まらなくなったときの安全装置
    leaveEffect: 'cpu',       // 対戦中に抜けた席の扱い（画面の確認・通知の文に使う）：'cpu'（CPU が引き継ぐ）/ 'forfeit'（抜けた人の負け）/ 'stop'（引き継がずに抜ける）/ 'resign'（自分で出たら負け、切断した席を替えたら CPU）/ 'lose'（'resign' と同じ扱いを、部屋の側だけで付ける。「退出で決着」の節）。設定で変わるなら (settings) => 扱い の関数。省略すると onPlayerGone があれば 'cpu'、なければ 'stop'
    disconnectGraceMs: 30000, // 対戦中に切断した席を、残った人が CPU に替えられるようになるまでの時間（ミリ秒。Infinity で替えられなくする。「切断した席」の節を参照）
    maxSpectators: 0,         // 観戦者の上限（つながっている人の数。既定 0 で観戦なし）。「観戦」の節を参照
    maxMessageLength: 8192,   // 端末から受け付けるメッセージの大きさの上限（JSON の文字数）
    perfectInformation: false, // 隠れた情報も先の乱数もないゲーム（先手を決めるだけなど）なら true。部屋の処理は見ない。test-kit の testOnline が、ビューにシードがあっても落とさなくなる
    notRandomKeys: ['food.seed'], // 名前がシード・乱数と同じだけのゲームの値の場所（終わりの部分。配列の番号は書かない）。部屋の処理は見ない。testOnline のシードの検査がその場所だけを外す（Wingspan の食べ物の「種子」）
    messagesPerSecond: 10,    // 1接続あたりの送信回数の上限（Lambda のメモリで数えるので目安）
    messagesBurst: 20,

    // ロビーの設定。共通部品は中身を知らない
    settings: {
        defaults: () => ({ winsNeeded: 3 }),                    // 既定値
        validate: (patch, current) => ({ ...current, ...patch }), // 検証して新しい設定を返す（だめなら GameError を投げる）
        forStart: (settings) => settings,                       // 開始時に create へ渡す内容（省略するとそのまま）
        forLobby: (settings) => settings                        // ロビーのメッセージに載せる項目（省略するとそのまま）
    },

    // 対戦を始める。返した値が room.game に入る
    // players: [{ id, name, isCPU }]、carry: 前の対戦の carryOver の結果、firstSeat: 先手の席（毎回ランダム。席順は変えず、先手だけを決める）、random: 乱数、now: サーバーの時刻
    create: ({ players, settings, carry, matchId, firstSeat, random, now }) => game,

    // 保存する形と動く形の変換（①型の replay 用）。省略すると、保存した値をそのまま使う
    restore: (saved, room) => Game.replay(saved.players, saved.options, saved.commands),
    persist: (game) => ({ players, options, commands }),

    // 各人に送るビュー。since は mark の値（操作の前のログの数など。最初は null）、room は部屋の状態（lobby と同じ形）
    view: (game, seat, { since, room }) => view,
    // 観戦者に送るビュー（誰の席でもない、公開の情報だけ）。書かなければ、観戦者には state を送らない
    spectatorView: (game, { since, room }) => view,
    mark: (game) => game.logs.length,                            // 操作の前に呼び、view の since に渡す
    joinMark: (game) => Math.max(0, game.logs.length - 200),     // 再接続したときの since

    // 操作ごとの処理。名前が端末から送る action になる
    actions: {
        command: { handle(ctx) { /* 保存する操作 */ } },
        relay: { readOnly: true, handle(ctx) { /* 保存しない操作（中継など） */ } },
        nextRound: (ctx) => { /* 関数だけ書くと { handle } と同じ */ },
        chat: { when: 'any', handle(ctx) { /* ロビーでも受け付ける（既定の 'playing' は対戦中だけ） */ } }
    },

    // 開始の条件を足す（lobby は部屋の状態）。始められない理由を返すと断り、null なら始める
    canStart: (lobby) => lobby.players.every(p => p.connected) ? null : '全員そろってから開始してください',

    isOver: (game) => game.phase === 'end',      // true になったら status を 'ended' にする
    carryOver: (game, carry) => ({ wins }),      // 対戦が終わったとき、次の対戦に残すもの（通算の勝ち数など）。席の番号の配列で持つと、対戦後に人が抜けて席が詰まったとき別の席に付くので、参加者の id（`players[].id`）をキーにして持つ
    // 省略可（1.13.0）：利用者ごとの記録に使う結果。{ winners: [席] } / { ranks: [席ごとの順位] } / { draw: true } /
    // { coop: true, won } / null（回数だけ）。省くと game.result.standings・ranking・winners・winner から取り出す（下の「利用者ごとの記録」）
    result: (game, room) => ({ winners: game.winners }),

    // CPU（共通側が、手数の上限まで、または人間の操作が必要になるまで進める）
    cpu: {
        needsStep: (game, room) => true,         // CPU が打つ番か（省略すると、step が false を返すまで進める）
        step: (game, { random, now, room }) => true, // 1手進める。false なら止める
        progress: (game) => game.commands.length // 記録の数。増えなければ止める（省略可）
    },

    // 対戦中に参加者がいなくなった（reason: 'left' 退出 / 'disconnected' 切断）。何もしなければ ctx.ignore()
    // reason: 'left' は退出、'disconnected' は切断。切断から disconnectGraceMs がたって、残った人が「CPU に替える」を選んだ席にも reason: 'left'（と takeover: true）で届く
    onPlayerGone(ctx, { seat, reason }) {},       // 席を CPU に替えるだけなら onPlayerGone: cpuTakesOver()（「CPU の引き継ぎ」の節）
    // 対戦中に新しい人が参加した（joinMidGame: true のとき）
    onJoin(ctx, { seat }) {},
    // 期限（手番の時間制限など）。Lambda はタイマーを持てないので、届いたメッセージ（ping を含む）のたびに確かめる
    deadline: (game, room) => game.turnStartedAt + 30000, // null なら期限なし
    onDeadline(ctx) {}
};
```

### 操作に渡す道具（ctx）

`actions` の `handle`・`onPlayerGone`・`onJoin`・`onDeadline` には、同じ形の `ctx` が渡る。関数は取り出して使ってよい（`({ game, reject, now }) => ...`）。

| 項目 | 内容 |
| --- | --- |
| `game` | 動く形のゲーム（最初に読んだときに restore する）。中身を変えれば、保存して各人にビューを送る |
| `seat` / `message` | 操作した人の席と、届いたメッセージ（期限切れでは `seat` は null） |
| `room` / `players` / `settings` / `matchId` / `status` | 部屋の状態（players には `left`・`connectionId`・`isCPU` がある） |
| `now()` / `random()` | サーバーの時刻と乱数（テストでは固定できる） |
| `isConnected(seat)` | 接続中か（CPU は常に接続中、退出した人は接続していない） |
| `opponents(seat = 自分)` | 自分以外の、退出していない参加者の席（2人対戦なら相手） |
| `reply(message)` / `toSeat(seat, message)` / `broadcast(message, { except, spectators })` | ゲーム独自のメッセージを送る（`spectators: true` で観戦者にも） |
| `toSpectators(message)` | つながっている観戦者に、ゲーム独自のメッセージを送る（中継型で、フィールドの様子を観戦者にも見せるときなど） |
| `reject(理由)` | 操作を断る。理由（`error`）と今のビュー（`state`）を本人にだけ返し、保存しない |
| `ignore()` | 古い操作・届く順のずれた操作などを、エラーを返さずに黙って捨てる（保存も、状態の送信もしない） |
| `noState()` | 保存はするが、各人のビューは送らない |
| `endMatch()` | 対戦を終える（`isOver` を使わないゲーム用） |

- 操作は `handle` が返ったあと、CPU を進め、`isOver` を確かめ、`persist` して保存し、部屋の状態（変わったときだけ）→ 各人のビュー → CPU の1手ごとのビュー（`cpu: true`）の順に送る
- `readOnly: true` の操作は保存しない。部屋の読み込みは1回だけ（接続→部屋番号の対応を Lambda のメモリに置くため）
- 対戦中だけの操作（既定）は、対戦の外から届いたものや、`matchId` が今の対戦と違うものを黙って捨てる
- 端末から届いた操作の検証と、記録する項目の絞り込みは、ゲームの側で行う。代行（proxy）のような「サーバーだけが記録する操作」があるゲームでは、端末から届いた操作を決まった種類と項目に絞り、その操作を端末から送れないようにする
- `reject` は、`game` を変える前に呼ぶ（保存はしないが、ビューは変えたあとの状態で作られるため）
- `onPlayerGone` などのフックで `game` を読んだら、変えたものとして保存してビューを送る。何も変えないときは `ignore()` を呼ぶ

### 部屋の状態

`room.status` は `'lobby'`（ロビー）→ `'playing'`（対戦中）→ `'ended'`（対戦後）。ゲームの細かい段階（mine-blocks の「問題の終わり」など）は `room.game` の中に置く。

- 対戦後は、ホストの「開始」（または全員の「もう1回」）で同じ顔ぶれのまま再戦し、「部屋に戻る」（誰でも）でロビーに戻る
- ロビーで抜けた人は席から外れ、後ろの人の席が詰まる。対戦中・対戦後に抜けた人は「退出」として席を残し、再戦かロビーに戻るときに外す
- ホストは「退出していない最初の人間」（接続中の人を優先）。席0が抜けても、次の人が引き継ぐ
- 席番号は接続の記録に持たず、部屋の players から connectionId で求める（席が詰まってもずれない）

### 部屋番号

- 部屋番号は数字4桁（スマホの数字キーボードで入れやすい）。使用中の部屋とぶつかったら、別の番号で作り直す
- 部屋は最後の操作から `roomTtlSeconds`（既定2日）で期限を迎える。期限を過ぎた部屋は、DynamoDB の TTL で消える前でも「ない」ものとして扱い、その番号は新しい部屋に使う
- 画面では桁数を直接書かず、`NetplayClient.ROOM_CODE_LENGTH`（入力欄の maxlength や説明の文）と `NetplayClient.isRoomCode(code)`（入力の確認）を使う
- サーバーは、桁数の違う部屋番号でも参加を断らない（4桁に変える前に作られた5桁の部屋にも、期限までは入れる）

### 公開の部屋（1.12.0 から、部屋はすべて公開）

- 部屋はすべて公開の部屋になる（個人のリポジトリなので、非公開の部屋は作らない）。`create` の `public` は見ない。前の版の画面が `public: false` や `public` なしで作っても公開になる
- NetplayClient の `createRoom(name)` は、1.12.0 より前のサーバーでも公開になるように `public: true` を付けて送る（2つめの引数は受け取って無視する）
- 部屋番号を知らない人も、`listRooms` の一覧から部屋番号を知って `join` で入れる（入ってからは、番号付きの部屋と同じ）。部屋番号は一覧の項目と招待URLの中にあるが、画面には出さない
- 一覧に載るのは、ロビーで待っていて、満員でなく、つながっている人がいて、期限を過ぎていない部屋だけ。新しく作られた順に最大20部屋
- 一覧に載せるのは、部屋番号・作った人の名前・人数・定員・設定（`settings.forLobby` を通したもの）・作った時刻。token は載せない
- 一覧は DynamoDB のテーブルを Scan して絞る（索引を足さないので、各ゲームのテンプレートは変えなくてよい）。Scan はテーブル全体を読むので、画面では一覧を開いたときと「更新」を押したときに取り、短い間隔で取り続けない
- 一覧は取った時点のもの。押すまでに始まった・満員になった・消えた部屋には入れない（`enterRoom` が `already_started`・`room_full`・`room_not_found` で reject する）ので、そのときは一覧を取り直す

画面に組み込むときは、次の3つを足す（最小の例は `examples/web/index.html`、通しの確かめ方は `examples/e2e.mjs`）

1. `net.createRoom(name)` で作る（公開・非公開の選択は置かない）
2. 入口を開いたときと「一覧を更新」ボタンで `await net.listRooms()` を呼び、`hostName`・`players`/`maxPlayers`（と要れば `settings`）を並べる。部屋番号は出さない。名前は参加者が入れた文字なので `textContent` で描く。空なら「待っている部屋はありません」と出す
3. 一覧の部屋を押したら `net.enterRoom(room.roomCode, name)` で入る。入ってからは、部屋番号で入ったときと同じ（`joined`・`lobby` が届き、招待URLも使える）

### 観戦

参加せずに、対戦を見るだけの人（観戦者）を部屋に入れられる。使うゲームだけが `maxSpectators` で有効にする（既定 0。観戦を入れる前のゲームの動きは変わらない）。

- 入り方：`join` に `spectate: true` を付ける（NetplayClient の `spectate(roomCode, name)`）。部屋番号から入るほか、`listRooms` に `spectate: true` を付けると、観戦できる公開の部屋（対戦中で、観戦の枠が空いている部屋）の一覧になる。ロビーでも対戦中でも、満員の部屋でも入れる
- 観戦者は `room.spectators`（名前・id・token・connectionId）に入り、席を持たない。ホスト・人数の下限と上限・「全員そろったら再戦」の判定には入らない
- 観戦者ができる操作は `ping`・`leave`・`stamp` だけ。ほかは `code: 'spectator'` で断る
- 上限：`maxSpectators` は、つながっている観戦者の数で数える。満ちていたら `spectators_full` で断る。切れた観戦者は token で戻れるように一覧に残し、新しい人が入るときに満ちていれば、切れた人から古い順に外す
- 途中から入ったとき：再接続と同じく `joined`（`seat: null`・`spectator: true`）→ `lobby`（`seat: null`・`spectator: true`）→ `state`（今の観戦者用のビュー。ログは `joinMark` から）の順に届く。token で戻ったときも同じ。取りこぼしたときの版つきの `ping` も、参加者と同じように効く
- 届くもの：`lobby` には全員分の `spectators`（`{ id, name, connected }`）が載る。観戦者の出入りでも `lobby` が届き直す。ビュー（`state`）は、ゲームの定義の `spectatorView(game, { since, room })` で作る（参加者の操作・CPU の1手ごとに、観戦者全員に同じものを送る。作るのは1回）。`spectatorView` を書かないゲームでは、観戦者に `state` は送らない
- スタンプ：観戦者も送れて、参加者と観戦者の全員に届く。観戦者が送ったものは `{ seat: null, spectator: { id, name }, stamp }`
- 試合が終わったら：観戦は続く。参加者と同じく、最後のビュー → `lobby`（`ended`）の順に届き、再戦が始まれば新しい対戦のビューが届く。ロビーに戻っても観戦者のまま（席に座る・席を立つ操作はない）
- 料金と負荷：観戦者1人ごとに、送信（PostToConnection）がビューのたびに1回増える。Lambda の呼び出しは増えない。観戦者の出入りで部屋を保存するので、保存のやり直しが少し起きやすくなる
- 公開・非公開：観戦の一覧に載るのは公開の部屋だけ（1.12.0 からは、部屋はすべて公開。前に作られた非公開の部屋も、部屋番号を知っていれば観戦できる）

3つの型での扱い

| 型 | 扱い |
| --- | --- |
| ①サーバーがゲームを進める（`examples/turn-game.js`） | 主な対象。`spectatorView` に、誰の席でもないビュー（手札・山札の中身など、隠す情報を入れないもの）を書く。各人の `view` と共通の部分を関数にしておくと、隠し忘れが起きにくい |
| ②中継（`examples/relay-game.js`） | サーバーに盤面がないので、中継（攻撃・フィールドの様子）を `ctx.toSpectators` で観戦者にも送り、画面は中継から描く。観戦者1人ごとに、中継の送信が毎秒数回ずつ増えるので、`maxSpectators` は少なめにする。`spectatorView` は、シードや勝ち数など隠すもののないビューでよい |
| ③早解き（`examples/race-game.js`） | 例では有効にしていない（観戦を断る）。サーバーには開始時刻と結果しかないので、有効にしても見えるのはカウントダウンと結果だけになる。途中経過を見せるなら、端末から途中経過を送り、`toSpectators` で中継する仕組みが要る |

ゲームに組み込むときは、次を足す

1. ゲームの定義に `maxSpectators` と `spectatorView` を書く（②型は、中継の操作で `toSpectators` も呼ぶ）
2. 入口は NetplayLobby が出す（1.40.0）：`maxSpectators` と `spectatorView` のあるゲームは、ふだんの一覧の返事に `spectatable: true` が付き、入口に「〇〇の部屋を観戦する」が並ぶ（対戦中の部屋があるときは、部屋を自分では作らない）。部屋の設定によって観戦の画面がないゲームは、定義に `canSpectate: (settings) => boolean` を書くと、その部屋を一覧に出さず、観戦も断る。NetplayLobby を使わない画面は `net.listRooms({ spectate: true })` と `net.spectate(code, name)` を使う
3. 観戦中（`net.isSpectator()`、`lobby.spectator`）は、操作のボタン・手札・ホストの操作を出さず、`state.view`（観戦者用のビュー）だけで描く。部屋を出るボタンとスタンプは残す
4. 参加者の画面に、要れば観戦者の人数（`lobby.spectators`）を出す

## メッセージ

すべてのメッセージに `serverNow`（サーバーの時刻）が付く。

### 端末 → サーバー（`action`）

| action | 内容 |
| --- | --- |
| `create` `{ name }` | 部屋を作る（部屋はすべて公開。`public` は見ない） |
| `listRooms` `{ spectate? }` | 入れる公開の部屋の一覧を頼む（部屋に入っていなくてよい）。`spectate: true` なら観戦できる部屋の一覧 |
| `join` `{ roomCode, name, token?, spectate? }` | 部屋に入る（token が参加者のものなら、その席に再接続する。観戦者のものなら観戦者として戻る）。`spectate: true` なら観戦者として入る |
| `leave` | 部屋を出る |
| `ping` `{ clientTime, version? }` | 接続の生存確認（期限のあるゲームでは、期限も確かめる）。`version`（端末が最後に受け取った部屋の版）より部屋が新しければ、今の `lobby` と `state` を送り直す |
| `start` / `ready` `{ ready }` / `backToLobby` | 開始・再戦の準備・ロビーに戻る |
| `setSettings` `{ settings }` / `addCpu` / `removeCpu` `{ seat }` | ロビーの操作（ホストだけ）。`removeCpu` は、切断から `disconnectGraceMs` がたった人の席も外せる（1.30.0。外された人が token だけで `join` すると `removed`。名前を付ければ、新しい参加として入れる） |
| `setGame` `{ game }` | 部屋のゲームを変える（ホストだけ。ロビー・対戦後） |
| `stamp` `{ stamp }` | スタンプを全員（観戦者も）に送る（保存しない） |
| `takeoverSeat` `{ seat }` | 切断したまま戻らない席を CPU に替える（1.23.0。部屋にいる参加者なら誰でも。「切断した席」の節） |
| それ以外 | ゲームの定義の `actions`（対戦中の操作には `matchId` を付ける） |

### サーバー → 端末（`type`）

| type | 内容 |
| --- | --- |
| `joined` | `{ roomCode, seat, token, playerId, spectator? }` 部屋に入った（再接続の情報として保存する）。観戦者は `seat: null`・`spectator: true` |
| `lobby` | `{ roomCode, game, status, public, matchId, hostSeat, rematch, minHumans, settings, players, spectators, seat, spectator?, disconnectGraceMs, takeoverable, leaveEffect, forfeit? }` 部屋の状態。`forfeit`（`{ seat }`）は、退出で決着した対戦の、出た人の席（ほかは項目なし。1.34.0）。対戦中も、参加者・観戦者が変わるたびに届く。`seat` は受け取る人の今の席（観戦者は `null` で、`spectator: true`） |
| `state` | `{ matchId, since, history?, view, cpu? }` 自分のビュー（観戦者には `spectatorView` のビュー）。`since` はビューを作った mark（なければ null）。`history` は、ビューの `logs`・`events` のうち定義が since で切っている（新しい分だけを運ぶ）配列の名前（1.11.0） |
| `rooms` | `{ spectate, spectatable?, rooms: [{ roomCode, hostName, players, maxPlayers, settings, createdAt, spectators?, maxSpectators? }] }` 入れる公開の部屋の一覧（`listRooms` の返事）。観戦の一覧には `spectators`・`maxSpectators` が付く |
| `error` | `{ message, code }`（`room_not_found`・`not_member`・`room_full`・`already_started`・`not_host`・`not_enough_players`・`need_humans`・`cannot_start`・`rejected`・`busy`・`invalid`・`spectator`・`spectate_unavailable`・`spectators_full`・`takeover_invalid`・`takeover_connected`・`takeover_too_early`・`takeover_done`・`already_in_room`・`seat_taken`・`create_limit`・`unknown_game`・`player_count_mismatch`・`internal`） |
| `left` / `pong` `{ clientTime }` / `stamp` `{ seat, stamp, spectator? }` | 退出した / ping の返事 / スタンプ（観戦者からは `seat: null` と `spectator: { id, name }`） |
| それ以外 | ゲーム独自のメッセージ（`ctx.reply` などで送ったもの） |

### 届く順番

- 再接続したときは `joined` → `lobby` → `state` の順に届く
- 操作のあとは、部屋の状態（変わったときだけ）→ 各人のビュー → CPU の1手ごとのビュー の順に届く
- ただし対戦が終わったとき（`status` が `'ended'` に変わったとき）だけは、最後の操作を反映したビューが先、`lobby`（`'ended'`）があとに届く。`lobby` が届いた時点で、ビューはもう終わった状態になっている
- NetplayClient は、CPU の手を間を置いて見せているあいだに届いた `lobby` を、まだ見せていないビューの後ろに並べて知らせる（ロビーに戻る `lobby` だけは、すぐ知らせて、残りのビューを捨てる）
- AWS では、メッセージどうしの間に時間差がある。手元のテスト用サーバーではほぼ同時に届くので、順番に頼る画面は AWS でも確かめる
- 上の順番が守られるのは、1つの操作から送られるメッセージの中だけ。操作ごとに別の Lambda が送るので、続けて操作すると、前の操作のビューがあとから届くことがある（pokemon-card-game で、t2 のビューのあとに t1 のビューが届いた）
  - `lobby` と `state` には、部屋の版（`version`。部屋を保存するたびに増える）が付く。NetplayClient は、前に受け取った `lobby`・`state` より古い版のものを、知らせずに捨てる
  - 同じ版のもの（CPU の手のように1回の保存で送ったビューや、断られた操作の返事）は捨てない
  - 部屋に入り直したら（`joined`）、版を数え直す
- 送信が API Gateway に断られて、`lobby`・`state` が届かないことがある（pokemon-card-game で、相手の番から自分の番に変わる版88が届かず、両方が相手を待ったまま止まった）。NetplayClient は、部屋にいて `lobby`・`state` が10秒届かなければ、最後に受け取った版を添えて `ping` を送る。部屋のほうが新しければ、再接続と同じ形の `lobby` → `state` が届く

### 開始に必要な人間の数（1.24.0）

オンライン対戦は人間同士で、CPU は人数合わせ。`start` は、人間の席（CPU でも退出済みでもない席）が `minHumans`（既定 2）に満たないと `need_humans` で断る。画面は同じ数を `lobby.minHumans` で受け取り、ホストの「ゲーム開始」を押せなくして理由を出す。`minPlayers`（席の数）とは別の検査で、人間1人＋CPU 1体は席が2でも始められない。ひとり用のゲームをオンラインにする仕組み（同じ盤で競う型）など、人間1人で始めてよい定義は `minHumans: 1` を宣言する。始まっている対局には効かない（切断した席を CPU に替えて人間が1人になっても続く）。

### 切断した席（1.23.0）

切断した人の席は、戻れるように残る。ゲームの `onPlayerGone` は切断では何もしないので（`reason: 'left'` だけ引き継ぐ）、そのままだと残った人はその人の番で止まって待ち続ける。そこで、切断から一定時間たった席を、残った人が CPU に替えられる。

- サーバー：切断した席に `disconnectedAt`（サーバーの時刻）を残す。戻る（token で join）・抜ける・替わると消す。定義の `disconnectGraceMs`（既定 30 秒。`Infinity` で替えられなくする）がたった席が「替えられる席」になる
- `lobby` に、`disconnectGraceMs`（替えられないゲームは null）と `takeoverable`（今替えられる席の配列。送った時点の値）を足した。`lobby.players[]` の切断中の人には `disconnectedAt` が付く。端末は `disconnectedAt + disconnectGraceMs` と時計のずれ（`net.serverNow()`）から、替えられる時刻を自分で求める（猶予の終わりに lobby は送られない）
- 操作：`takeoverSeat` `{ seat }`（NetplayClient は `net.takeoverSeat(seat)`）。部屋の参加者なら誰でも送れる（観戦者は `spectator`）。サーバーはその席を「抜けた」（`left: true`）にして、`onPlayerGone(ctx, { seat, reason: 'left', takeover: true })` を呼ぶ。ゲームの定義は変えなくてよい（今の引き継ぎがそのまま働く）。猶予の前・つながっている席・すでに替わった席・CPU・範囲外・対戦中でない部屋は、`takeover_too_early`・`takeover_connected`・`takeover_done`・`takeover_invalid` で断る。替わった人は、戻れない（退出と同じ）
- ロビーで切れていた席の猶予は、対戦を始めた時刻から数える（始まった直後には替えられない）
- 画面の文は、`lobby.leaveEffect` で変わる（ボタンは「CPUに替える」「相手を負けにする」「対戦から外す」。退出の確認の文も同じ）
- 画面：NetplayLobby が、対戦中に切断した席が猶予を過ぎたら、小さな通知「〇〇さんの接続が切れています［CPUに替える］［待つ］」を出す（`.netplay-takeover`。ゲームの HTML は要らない）。［待つ］で閉じたら60秒は出さず、切れたままなら出し直す。観戦者・自分が切れているとき・オンラインでない対戦（NetplayLobby が動かない）では出ない

### CPU の引き継ぎ（cpuTakesOver）

抜けた席を CPU に替えるだけの `onPlayerGone` は、関数で作る（`netplay-kit/server/cpu-takes-over.js`。サーバー側は写さず import するだけ）。

```js
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    // ...
    onPlayerGone: cpuTakesOver(),
    // 終局が game.isOver でないとき、CPU の強さも決めるとき：
    // onPlayerGone: cpuTakesOver({ isOver: (game) => game.phase === 'over', cpuLevel: 'normal' }),
};
```

- 挙動：`reason` が `'left'` 以外（切断）か、終局済みなら `ctx.ignore()`。そうでなければ `ctx.game.players[seat].isCPU = true`。切断席の CPU 切替（`takeover: true`）でも同じ（reason は `'left'` で届く）
- `isOver`：`(game) => boolean` の関数、または `game` のメソッド・プロパティ名の文字列。省略すると `game.isOver` を見る（`isOver()` のメソッドでも `isOver` のプロパティでもよい）
- `cpuLevel`：文字列、または `(game, seat, settings) => 文字列`（`settings` は部屋の今の設定）。指定すると `players[seat].cpuLevel` に入れる（省略すると触らない）
- `onLeave`：`(game, seat) => boolean`。自分で部屋を出たとき（`takeover` でないとき）だけ呼ばれる。投了などで終局させて `true` を返すと、CPU は引き継がない。`false` なら CPU が引き継ぐ。定義に `leaveEffect: 'resign'` も書く（将棋・チェス・囲碁・五目並べ）
- 記録（`persist`・setup）にも CPU を写すなど、引き継ぎに別の処理が要るゲーム、代行（`proxy`）で続けるゲームは、これまでどおり `onPlayerGone` を自分で書く

### 退出で決着（leaveEffect: 'lose'。1.34.0）

投了の操作がない2人専用の対戦で、自分で部屋を出た人を負け、残った人を勝ちにする。定義に `leaveEffect: 'lose'` を書くだけで、ゲームのルールは変えなくてよい。

- 対戦中に自分で部屋を出る（別の部屋に移る場合も）と、`onPlayerGone` を呼ばずに `status` を `'ended'` にし、部屋に `forfeit: { seat, matchId }` を残す。ゲームの状態は変えないので、`carryOver` も呼ばず、`state` も送り直さない（ゲームの画面は、対戦中の局面のまま）。ゲームが終わっていれば（`isOver`）、何もしない
- 切断と、切断した席の `takeoverSeat` は、`'resign'` と同じく CPU の引き継ぎ（`onPlayerGone` は書いておく）
- `forfeit` は、次の対戦の開始・ロビーに戻る・ゲームの変更で消える
- 記録は、定義の `result` を見ずに、出た席を負け・ほかの席を勝ちにする
- 画面：NetplayLobby が、盤面の上に「〇〇さんが部屋を出たので、あなたの勝ちです」（観戦者には勝った人の名前）の窓を出す。［もう一度］（観戦者には出さない）・［盤を見る］・［部屋を出る］。閉じたら同じ対戦では出し直さない（読み込み直して戻ったときは出る）。盤を見ている間は、画面の下に「対戦は終わりました」と［もう一度］・［部屋を出る］を出す（ゲームの状態は途中のままなので。1.35.0）。ゲームが開いている `<dialog>` は、窓を隠して押せなくするので、出すときに閉じる（1.36.0）

### CPU の強さの設定（levelSettings）

ロビーで CPU の強さを選ぶゲームは、`netplay-kit/server/level-settings.js` で設定を作る。画面の欄は packages/cpu-level の `cpuLevelSetting()`。

```js
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const level = levelSettings(normalizeLevel);              // ほかの設定があれば levelSettings(normalizeLevel, { base: { defaults, validate } })

export default {
    // ...
    settings: level,
    create: ({ players, settings }) => new Game(level.players(players, settings)),  // CPU の席に cpuLevel を付ける
    onPlayerGone: level.takeover()                        // 引き継いだ CPU にも、選んだ強さを使う（cpuTakesOver の isOver も渡せる）
};
```

- 既定は「ふつう」（`normal`）。強さがない部屋や、壊れた値は `normal` になる
- `level.of(settings)` で、部屋の強さを読む（強さを `players` 以外に持つゲーム用。`options` に渡すなど）
- Game が `players` の `cpuLevel` を覚えないゲームは、定義を `level.remember({ ... })` で包む。強さは `game.cpuLevel` に入り、記録にも残る。`step` では `PROFILES[game.cpuLevel]` のように読む（前からある部屋は `undefined` なので、今までの既定になる）
- `key` で設定の名前を変えられる（既定は `level`）

### 部屋の状態の players

`lobby.players` には、対戦中・対戦後に抜けた人（`left: true`）も入る。席番号（`seat`）を崩さないためで、ロビーに戻るか再戦すると外れる。画面で表示から外すときも、参加者は配列の位置ではなく `seat` で引く。

## 画面側（NetplayClient）

```js
// ES モジュール（dominion・lucky-numbers・panel-de-pon）
import NetplayClient from './netplay/netplay-client.mjs';
// 普通の <script>（mine-blocks）: <script src="js/netplay/netplay-client.js"></script> のあと window.NetplayClient

const net = new NetplayClient({
    serverUrl: NetplayClient.resolveServerUrl({ deployed: 'wss://...' }), // localhost では ws://localhost:8787、?server= で変えられる（公開したページでは手元のサーバーだけ）
    storageKey: 'mineBlocks.online',  // 参加情報を保存するキー（ゲームごとに変える）
    cpuStepDelayMs: 450               // CPU の手（cpu: true）を間を置いて届ける（省略するとすぐ届ける）
    // 手ごとに変えるなら関数を渡す: (next, previous) => ms。next はこれから見せる state、previous は直前に見せた state（なければ null）
    // 1手に1回だけ呼ぶので、乱数で決めてもよい。見せ方を遅らせるだけで、サーバーではもう決まっている
});
net.on('lobby', (lobby) => render(lobby));
net.on('state', ({ view, cpu }) => show(view));
net.on('relay', (message) => applyAttack(message.data)); // ゲーム独自のメッセージは type 名で受け取る
net.on('error', ({ message, code }) => showError(message));
net.on('connection', (connected) => showConnection(connected));

await net.createRoom(name);          // 部屋はすべて公開。joinRoom(code, name) / resume()
const rooms = await net.listRooms(); // 入れる公開の部屋の一覧（入るときは enterRoom(rooms[0].roomCode, name)）
await net.spectate(code, name);      // 観戦で入る（断られたら reject。enterRoom(code, name, { spectate: true }) と同じ）
await net.listRooms({ spectate: true }); // 観戦できる部屋の一覧
net.isSpectator();                   // 観戦中か（観戦者は net.seat が null）
net.send('solved', { round: 1 });    // ゲームの操作（今の matchId を付けて送る）
net.start(); net.ready(); net.backToLobby(); net.setSettings({ winsNeeded: 2 }); net.stamp('👍'); net.leave();
net.serverNow();                     // サーバーの今の時刻（toLocalTime(serverTime) で端末の時刻に直す）
NetplayClient.isRoomCode(code);     // 入力された部屋番号の形を確かめる（桁数は NetplayClient.ROOM_CODE_LENGTH）
net.inviteUrl(); net.setRoomUrl(code); NetplayClient.roomCodeFromUrl();  // 招待URLには ?server= を残す（keepParams で変えられる）
// ?server=・?stats= は、公開したページでは手元（localhost・127.0.0.1）のサーバーだけを受け付ける（NetplayClient.overrideParam）
NetplayClient.inviteRoomCode();      // 招待URLの部屋番号（数字4桁のときだけ。なければ null）
await net.enterRoom(code, name);     // joinRoom と同じだが、参加できたら resolve、断られたら reject（error.code）
await net.joinFromInvite(name);      // 招待URLの部屋に enterRoom で入る（招待URLでなければ null）
```

- 接続中は5分ごとに ping を送る（API Gateway の WebSocket は、10分間何も送らないと切れる）。切れたら（2時間で必ず切れる）同じ席につなぎ直す。スマホのスリープから戻ったときは、待たずにつなぎ直す
- ping を送って `pongTimeoutMs`（既定10秒）何も届かなければ、切れたとみなして接続を捨て、つなぎ直す（close の知らせが来ないまま通信だけが死ぬことがある）。画面に戻ったときも、つながって見える接続には ping を送って同じように確かめる
- つなぎ直しの `join` は、`rejoinTimeoutMs`（既定10秒）返事がないか、`busy`・`internal` なら、間を伸ばしながら送り直す（このときの `error` は知らせない）。`room_not_found`・`not_member`・`removed` は `roomLost`、`seat_taken` は `seatTaken` を知らせて、参加情報を消して閉じる
- 切れている間の `send` などは false を返す。つなぎ直しを予約してあれば、送るたびには接続しない。部屋に戻ったかは `net.isReady()`（つながっていて、切れたあとなら `joined` が届いた）
- 時計のずれは、ping の往復時間の半分を引いて、一番速かったときの値で直す
- 部屋にいて `lobby`・`state` が `syncIdleMs`（既定10秒、0 で止める）届かなければ、版を添えた ping で取りこぼしを確かめる。ゲームの側は、送り直された `lobby`・`state` をふだんどおり描けばよい
- 保存した部屋に戻れなかったら（部屋が消えた・退出済み）、保存した参加情報を消す
- 画面の描画は持たない。画面と「ローカル対戦と同じ形」の包み（`OnlineGameController`）は `netplay-lobby.js` にある（「入口とロビーの画面」の節）
- `createAndEnter(name)`・`enterSavedRoom()` は、`createRoom`・`resume` と同じだが、`enterRoom` と同じ形で resolve・reject する（10秒の時間切れがある）
- `createRoom`・`joinRoom`・`resume` は送るだけで、つながらなければ例外を投げる。結果は `joined`・`lobby`・`error` のイベントで届く
- `enterRoom` の reject の `error.code` は、サーバーのコード（`room_not_found`・`room_full`・`already_started` など。`error.fromServer` が true）か、`not_connected`（つながらない）・`disconnected`（返事の前に切れた）・`timeout`（10秒返事がない）。`error` のイベントもこれまでどおり届くので、知らせを二重に出さないようにする
- `listRooms()` は、一覧が届いたら部屋の配列で resolve する。reject の `error.code` は `not_connected`・`disconnected`・`timeout`（10秒返事がない）
- `leave()` は、URL の部屋番号（`?room=`）も外す（再読み込みで、また参加しようとしないように）。消すのは、自分の部屋番号と token の参加情報だけ。切れている間の退出は、届くまで参加情報に `leaving` の印を付けて残し、その部屋にはひとりでに戻らない
- NetplayLobby の `open()` は、前の部屋の参加情報があれば、先にそこへ戻るのを試す。通信の失敗なら参加情報を残して入口を出し、部屋は自動で作らない。入口の「戻る」と、戻る途中の「やめる」は退出しない
- 部屋を作る・入る返事がないまま10秒たつ（切れる）と、NetplayLobby は接続を捨てて入口に戻す。あとから部屋ができても入らない（誰もつながっていない部屋は一覧に出ず、やがて消える）

### 招待URLで開いたとき

各ゲームは、次の流れに合わせて画面を作る（lucky-numbers の作りを元にした）。

1. `NetplayClient.inviteRoomCode()` があり、名前がわかれば、画面を挟まずに `net.joinFromInvite(name)` で入る。名前は `net.session?.name` か、ゲームの側で保存している名前を使う（「あなた」のような既定の名前は、わからないものとして扱ってよい）。同じ部屋に入ったことがあれば、保存したトークンで同じ席に戻る（再読み込みしても人数は増えない）
2. 名前がわからなければ、「招待された部屋に参加」の見出しで、名前の欄と「参加する」「戻る」だけを出す（部屋を作る・部屋の一覧は隠す。部屋番号は出さない。名前の欄にフォーカスし、Enter でも参加する）
3. 入れなければ（reject）、理由を知らせて、いつものオンラインの入口に戻す。サーバーに断られたときは、`joinFromInvite` が URL から部屋番号を外している。通信の失敗（`not_connected` など）では外さないので、もう一度試せる
4. 「戻る」では `net.setRoomUrl(null)` で URL から部屋番号を外す。「部屋を出る」は `leave()` が外す

```js
const roomCode = NetplayClient.inviteRoomCode();
if (roomCode) {
    const name = net.session?.name ?? savedName();
    if (!name) return showInviteScreen(roomCode);   // 2.
    try {
        await net.joinFromInvite(name);              // 1.
    } catch (error) {
        showOnlineMenu(error.message);               // 3.
    }
}
```

## 1つのサーバーで全ゲーム（1.10.0）

web-games では、全ゲームを1つの WebSocket の API・Lambda・テーブルで受け持つ（docs/server-merge.md）。ゲームは、つなぐときの URL の `?game=<名前>` で選ぶ。

- 保存先の `keyPrefix`：`createHandler(定義, { keyPrefix: '<名前>' })` で、部屋のキーが `ROOM#<名前>#部屋番号` になる（部屋番号がゲームどうしで重なっても、ほかのゲームの部屋には入れない）。公開の部屋の一覧も、そのゲームの部屋だけ。渡さなければ今までどおり
- `createRouter({ loadGame })`（`router.js`）：`$connect` で `?game=` を確かめ（`game-name.js` の形で、`loadGame(name)` が定義を返すときだけ。ほかは 400）、`GAME#接続ID` に記録する。以降のメッセージと切断は、全ゲーム共通の handler（`createUnifiedHandler`）に、ゲームの名前と一緒に渡す。`loadGame` は、そのゲームの定義（か、定義を default で export するモジュール）を返す関数で、使うゲームだけを読み込む。直下の `server/src/handler.js` は `` loadGame: (name) => import(`../../games/${name}/server/src/game-definition.js`) `` と書いていて、esbuild がこの形の `import()` を、ゲームごとの chunk にまとめる（`scripts/build-server.mjs`）
- `startMultiDevServer({ load })`（`dev-server.js`）：手元のテスト用サーバーを1つのポートで全ゲーム分動かす。`load(name)` はゲームの定義（かそのモジュール）を返す。保存先は1つの MemoryStore を共有し、AWS のまとめた入口と同じく `keyPrefix` は付けない（部屋番号は全ゲームで共通で、部屋の `gameName` が正）。知らないゲームの接続は 4004 で閉じる。web-games の `npm run dev:online` がこれを使う
- MemoryStore も `new MemoryStore({ keyPrefix, from })` で同じ形を試せる（`from` に渡した MemoryStore と保存場所を共有する）

## 利用者ごとの記録（1.13.0）

ログインは名前だけ（ロビーと同じ `netplay.name`）。ゲームごとに回数・勝ち・負け・引き分けと、オンラインの相手ごとの勝ち負けを残す。

- サーバー：`RoomService` の `onMatchEnd` が、対戦の終わりを保存できたときに対戦ごとに1回だけ呼ばれる。まとめた入口（`createUnifiedHandler`）は環境変数 `STATS_TABLE_NAME` があれば、1ゲームの `createHandler` は `STATS_TABLE_NAME` と `keyPrefix` があれば、`stats.js` の `createMatchRecorder` をつなぎ、人の席の結果を `DynamoStatsStore` に書く（同じ対戦は二重に数えない）
- 結果は定義の `result` があればそれ、なければ `stats.js` の `resultOf` が決まった形の項目から取り出す。取れなければ回数だけを数える
- 記録はオンライン（`on|<ゲーム>|…`）とオフライン（`off|<ゲーム>|…`）を分けて数える。`GET /stats` は `games.<ゲーム>` に `online`・`offline`・`legacy`（分ける前の記録。なければ null）・合計・`vs`（人の相手だけ。CPU の相手ごとは残さない）を返す（形は docs/user-stats.md）。1.18.0 はサーバーだけの変更で、ゲームへの同期は要らない
- HTTP API：`stats-handler.js`（`GET /stats?name=`・`POST /results`）。`startMultiDevServer` は同じポートの HTTP で、メモリの保存先で受け持つ
- 画面：`client/user-stats.js`（ログイン・ローカル対戦の結果の待ち行列と送り直し・記録の読み込み）。デプロイ先は、サイトの直下の `online-url.js` の `DEPLOYED_STATS_URL`（`node scripts/set-online-url.mjs --stats <URL>`。同期は要らない）

### 全ゲームの待っている部屋（1.14.0）

- `RoomService` は部屋を保存するたびに、ゲームごとの一覧と同じ条件（公開・ロビー・満員でない・人がつながっている）で、載せる部屋にだけ `openList`（`'OPEN'`）・`openAt`・`lobbyEntry`（ホスト名・人数・定員）を付ける
- `DynamoStore.listOpenRooms` は、`openList`・`openAt` を鍵にした索引 `OpenRooms` を1回 Query する（テーブルを Scan しない）。`MemoryStore.listOpenRooms` も同じ形
- `createStatsHandler({ store, rooms })` に保存先を渡すと `GET /rooms` を受ける。画面は `user-stats.js` の `fetchOpenRooms`。入るときは招待URLと同じ `<ゲーム>/?room=<部屋番号>`

### お気に入り（1.15.0）

- 入口のページのお気に入りのゲームを、利用者の項目（`USER#<名前>`）の `favorites`（ゲームの名前の一覧）に置く。記録の数とは別で、`statsFromItem` は読まない
- `createStatsHandler` は、保存先が `getFavorites`・`setFavorites` を持てば `GET /favorites?name=`（`{ name, games }`）と `PUT /favorites`（本文 `{ name, games }`。丸ごと置き換え、揃えた一覧を返す）を受ける。一覧は `normalizeFavorites` で揃え（重なりを除いて名前の順、300 まで）、形が違えば 400
- 書き込む API の上限と名前の変更は、末尾の「変更の履歴」の 1.27.0 を参照（`POST /rename`、`limits`、`claimRate`・`renameUser`）
- `DynamoStatsStore`・`MemoryStatsStore` が持つ。画面の部品（`user-stats.js`）は変えていないので、ゲームへの同期は要らない（入口のページは web-games の `scripts/portal/favorites.js`）

### 部屋がなければすぐ作る（1.16.0）

- 入口（`NetplayLobby.open()`）で一覧を取って、待っている部屋がなく、名前（`netplay.name`）がわかれば、そのまま部屋を作って待合室に入る（#7）
- 名前がわからなければ、今までどおり入口のまま。「一覧を更新」では作らない。部屋があれば今までどおり一覧を出す

## 入口とロビーの画面（netplay-lobby.js、1.10.0）

どのゲームでも同じ入口（名前・部屋を作る・参加できる部屋の一覧）とロビー（参加者・CPU の追加と外す・設定・開始・招待URL・退出）を、`body` の下に重ねて出す。ゲームの画面の作りに依らない（CSS は `.netplay-lobby` の下だけ。色は `--np-bg`・`--np-fg`・`--np-accent` などで変えられる）。使い方はファイルの先頭のコメント。

- `resolveOnlineServerUrl({ game, deployed })`：`?server=`（公開したページでは手元のサーバーだけ）、手元（localhost）なら `ws://localhost:8787`、なければ `deployed`。どれにも `?game=<game>` を付ける。`deployed` が空で手元でもなければ `null`（ゲームの側は「オンラインで遊ぶ」を隠す）
- `NetplayLobby`：`open()`・`boot()`（招待URLか前回の部屋に入る）・`rematch()`（結果の「もう一度」）・`confirmLeave()`（対戦中の「ホーム」）・`leave()`。対戦が始まると `onStart(controller)`、ビューが届くと `onUpdate()`、操作を断られると `onError(message)`、部屋を出ると `onExit()`。操作を送った時点で `onPending(controller)`（1.25.0。返事が届くまで `controller.awaitingResponse` が true。「送信中…」を出したいゲーム用）
- ロビーの設定（`settings`）：`{ key, label, options: [{ value, label }] }` は1つを選ぶボタン列。`type: 'multi'`（1.26.0）は複数を選ぶ欄で、値は選んだ `value` の配列（定義の `settings.validate` が受ける形）。閉じているときは要約（全部なら「すべて（N件）」。`summary(values)` で差し替え）と［変更］、押すと一覧が開く。`options` に `note`（説明の1行）・`tag`（右に出す印）、`presets: [{ label, values: 'all' | [value] }]`（一度に変えるボタン）、`min`（既定1。これ未満には減らさない）を付けられる。入口の部屋の一覧にも要約が出る
- `OnlineGameController`：`getView()`・`send(command)`（返事を待つ間は false）・`isOnline: true`。`hint`・`undo`・`pause`・`resume`・`stop` は何もしない
- 記録をためる（1.11.0）：state の `history` に挙がった `logs`・`events` を、対戦の初めからためてから `getView()` で返す（ローカル対戦の getView() と同じく、記録の一覧は全部そろう）。`seq`・`n` の番号を持つ項目は番号で、番号のない項目は `since` の位置で重ねる（間の版が届いていなければ空けておき、順が入れ替わって後から届いた古い版の分で埋める。`staleState`）。対戦（`matchId`）が変わったら捨てる。再接続のあとは、定義の `joinMark` より前の記録は戻らない。ゲームの側でためる処理（brass-birmingham・concordia・coup）は、そのままでも二重にはならない（番号や件数で重ねているため）。`createViewHistory()` を単独でも使える
- RoomService は、配列を since で切っているかを、定義ごとに最初の1回だけ since なしのビューと比べて決める（`historyOf`）
- 名前は `localStorage` の `netplay.name` に、全ゲームで共有して覚える
- 部屋はすべて公開で、部屋番号は画面のどこにも出さない（1.12.0）
  - 入口：部屋番号の欄と公開の選択はない。開くと参加できる部屋の一覧を取り（「一覧を更新」で取り直す）、作った人の名前・人数/定員・設定（`settings` の label と、選んでいる項目の label）を出す。押すとその部屋に入る。入れなければ、理由を出して一覧を取り直す
  - 招待URL：「招待URLを共有」は、共有の文を「〈タイトル〉の部屋に招待します」にし、部屋番号は URL の中にだけ入れる。共有もコピーもできなければ、今のページの URL を招待URLにして、アドレスバーから送ってもらう
  - 招待URLで開いたとき：名前がわかればそのまま入り、わからなければ「〈タイトル〉：招待された部屋に参加」の見出しで、名前の欄と「参加する」「戻る」だけを出す（Enter でも参加する）。通信の失敗なら招待の画面のまま、断られたら一覧の入口に戻す
  - 待合室：部屋番号と公開の印は出さない（人数・参加者・設定・招待URL・開始・退出）

### CPU の強さの勧め（1.39.0）

`user-stats.js` の `recordResult` は、CPU との対戦の勝ち負けをゲームごとに端末（`netplay.cpuStreak`）に覚える（ログインしていなくても）。同じ強さで3回続けて負けたら［CPU を弱くする］、勝ったら［CPU を強くする］を、開いている結果の窓に足す。押すと次の対局から1段変わる（強さの欄のボタンを押し、「もう一度」が使う `<設定の鍵>.start` の控えも直す）。出すのは1回で、次はもう3回続いてから。ゲーム側の変更は要らない。

- 効くゲームの形：強さの欄が `#cpu-level`・`#level`・`#level-select` で、ボタンの値が `easy`・`normal`・`strong`、選択中の印が `aria-checked`・`aria-pressed`・class（`active`・`selected`・`on`）。結果の窓は `dialog#result` か `dialog#result-dialog`。形が違えば何もしない
- 出さないとき：いちばん弱い（負け続き）・強い（勝ち続き）、対戦相手の欄が CPU 以外、引き分け（続きが切れる）、協力ゲームと勝敗がチップの増減のゲーム（`SKIP_GAMES`）。オンライン対戦は `recordResult` を呼ばないので出ない
- 「もう一度」で前の対局の設定をそのまま使うゲームは、最初の画面から始めた対局で強さが変わる

### 招待の QR コード・版の違い・画面を離れている間（1.38.0）

- 待合室の「QRコード」で、招待URL を QR コードにして出す。外のサービスは使わず、`netplay-lobby.js` の中で描く（`encodeQr`・`qrSvg`。バイトモード・誤り訂正 M・版 1〜10 で、213 バイトまで）
- 通信の形の番号：前の版の画面では続けられない変更（ビューの形・操作の名前などを変える）ときだけ、ゲームの定義の `protocol` と `NetplayLobby` の `protocol` を同じ値に上げる（既定 1）。netplay-kit 自体の変更なら `room-service.js` の `PROTOCOL` と `NetplayClient.PROTOCOL`。サーバーのほうが大きいと、画面は「新しい版があります。読み込み直してください」を出す（追い出さない。読み込み直すと、保存した参加情報で対戦に戻る）。ふつうの配備では上げない。1 のうちは何も送らない。1.37.1 までの画面には、この知らせは出ない。画面のほうが新しいときは何も出さないので、番号を上げるときはサーバーも一緒に配備する
- state の `step` は、対戦が進んだ回数（操作・CPU の手・時間切れ）。つなぎ直しや取りこぼしで送り直す state には `catchup: true` が付く。画面を離れている間に2回以上進んでいたら「離れている間に、対戦が進みました」を出す。`NetplayLobby` に `onShowHistory` を渡すと「記録を見る」が付く。回数は手数と同じとは限らないので、数は出さない

## 同期

画面側（`client/`）だけを、各ゲームに写す。web-games の直下で実行する。

```bash
# 画面側を写す（2回目からは lock の場所を使う。lock の serverDir は null）
node packages/netplay-kit/scripts/sync.mjs games/<ゲーム>

# コピー先が手で直されていないか確かめる（直されていたら終了コード1。netplay-kit より古ければ知らせる）
node packages/netplay-kit/scripts/sync.mjs check games/<ゲーム>
```

- 写すのは `netplay-client.js`・`netplay-client.mjs`・`netplay-lobby.js`・`user-stats.js`。場所は、`public/js` があれば `public/js/netplay/`、なければ `js/netplay/`（`--client-dir` で変えられる。2回目からは lock の場所を使う）
- 写しの先頭には、版とコミットを書いた1行が付く
- ゲームの直下の `netplay-kit.lock.json` には、版（package.json の version）・コミット・`serverDir`（いつも null）・`clientDir`・各ファイルの sha256 が入る。コピー先が手で直されていたら、同期は止まる（`--force` で上書きする）
- 直したいところがあれば、netplay-kit で直してテストし、コミットしてから各ゲームに同期する。写しの流れ（元の変更と写し直しを同じ流れでコミットする）は、[docs/architecture.md](../../docs/architecture.md) の「共通部品の写し」
- netplay-kit の `client/` にコミットしていない変更があれば、同期は止まる（ほかの作業の途中のコードを配らないように）。作業中のまま試しに配るときだけ `--allow-dirty` を付ける（lock のコミットに `-dirty` が付く）

### サーバー側は写さない

- サーバー側は `netplay-kit/server/*.js` として import する（`import { createHandler } from 'netplay-kit/server/handler.js'`、テストは `netplay-kit/server/testing.js`）。ゲームの `package.json` の `dependencies` に `"netplay-kit": "*"` を書く。Lambda 用には esbuild でまとめる（直下の `npm run build:server`）ので、写しは要らない
- サーバー側は import しているので、netplay-kit を直すと、使っている全ゲームのサーバーがすぐ新しい版になる。直したら `npm test -w packages/netplay-kit` と、使っているゲームのテスト（`npm run test:game -- <ゲーム>...`）を流す。CI の `test.yml` は、netplay-kit を直すと、依存に書くか、テストで import しているゲームのテストも流す（`scripts/changed-games.mjs`）
- 画面側の写しは、同期するまで古い版のまま。サーバーは古い版の画面とも話せるように、項目を足すだけの変更にする

## 新しいゲームに入れる

手順の全体は [docs/architecture.md](../../docs/architecture.md) の「新しいゲームを足す手順」と [docs/online.md](../../docs/online.md)。オンライン対戦の部分は、次のとおり。

1. `games/<名前>/server/src/game-definition.js` に、ゲームの定義を書く（`export default`。ルールのコードは画面側の `public/js/` から import する）
2. `handler.js` は書かない（まとめたサーバーが `game-definition.js` を直接読む。個別デプロイ用の `handler.js` が残るのは前からの7本だけ）
3. ゲームの `package.json` の `dependencies` に `"netplay-kit": "*"` を書く
4. 画面側を `node packages/netplay-kit/scripts/sync.mjs games/<名前> --client-only` で写し、`public/js/online-config.js`（`GAME` だけを書き、`export const getServerUrl = await createServerUrlGetter(GAME);`。配備先の URL はリポジトリ直下の `online-url.js` に1か所ある）を書いて、画面の接続を `NetplayLobby`・`NetplayClient` につなぐ
5. `test/online.test.js` で `testOnline({ definition, suggest })`（`test-kit/online.js`）を呼ぶ
6. 手元では、直下の `npm run dev:online`（全ゲームを1つのポートで）で試す

## サーバー（AWS）

web-games の本番は、全ゲームで1つのスタック `web-games-online`（東京リージョン）。テンプレート（`template.yaml`）と `samconfig.toml` は直下の `server/` にあり、配備は `npm run deploy:server` か `deploy-server.yml`（[docs/online.md](../../docs/online.md) の「配備」、[docs/server-merge.md](../../docs/server-merge.md)）。受け付けの上限は、`samconfig.toml` の `ThrottlingRateLimit`・`ThrottlingBurstLimit`（全ゲームの合計）と、1接続あたりの定義の `messagesPerSecond`。

`template/template.yaml` は、ゲームを単独のスタックで配備するときの見本で、同期はしない。

- 料金の通知（AWS Budgets）は、組織が管理するアカウント全体の通知（実績・予測が 20 ドルごとに知らせる）に任せる。ゲームのスタックには入れない
- ping も受け付け上限に数える（1人あたり5分に1回と、部屋で10秒何も届かなかったときに1回なので、ほとんど増えない。版を添えた ping は部屋を1回読む）
- 部屋と接続は、DynamoDB から強い整合性（ConsistentRead）で読む。既定の結果整合性では、保存した直後に1つ前の部屋が返ることがあり、古い部屋で操作を判定してしまう（pokemon-card-game で、版31を送ったあとの操作の返事が版30になった）
- 端末への送信が API Gateway に断られたら（429 `TooManyRequestsException`）、0.1・0.3・0.9秒待って3回まで送り直す（pokemon-card-game の速い通しの試験で、対戦が始まる `lobby` が届かず止まった）
- それでも送れなかったら、Lambda のログに `{"event":"send_failed", connectionId, type, version, error, status, attempts}` を1行残す。返事が届かないと言われたら、CloudWatch Logs で `send_failed` を探す（`GoneException` は切れた接続で、ふだんから出る）
- 送り直しても届かなかった `lobby`・`state` は、端末が10秒後に版を添えた ping で取り直す（429 の原因はわかっていない。受け付け上限には数えられず、ping を毎秒9件送り続けても断られなかった）

### GitHub Actions での自動デプロイ

直下の `.github/workflows/deploy-server.yml` が、main への push でスタック `web-games-online` をデプロイする。ロールと OIDC プロバイダは、次の2つのテンプレートで作る（どちらも同期はしない）。

- `template/github-oidc.yaml`（スタック `netplay-github-oidc`）: GitHub からのログインを受け付ける OIDC プロバイダ。アカウントに1つだけ。**このスタックは消さない**（消すと GitHub Actions のデプロイがすべて失敗する）
- `template/github-deploy.yaml`（スタック `web-games-github-deploy`。`GameName=web-games`、`RepositoryName=asobiba`）: ロール2つ

| ロール | 使う人 | できること |
| --- | --- | --- |
| `web-games-github-deploy` | GitHub Actions（`123yoshidandy/asobiba` の main だけ） | `web-games-online` のスタックを、CloudFormation 用のロールを渡して CloudFormation に頼む。成果物を共有のバケットの `web-games-online/` の下に置く |
| `web-games-cfn-deploy` | CloudFormation | Lambda・DynamoDB・ロググループ・実行ロール（名前が `web-games-online-*` のもの）と、API Gateway を作る |

- API Gateway は API の ID が乱数で名前から絞れないので、CloudFormation 用のロールには API 全体を許している。ただし、このロールを使えるのは CloudFormation だけで、CloudFormation は自分のスタックのリソースしか変えない。GitHub 用のロールは API Gateway を直接触れない
- 実行ロールにはインラインのポリシーを付けられるので、main に push できる人は、Lambda を通して広い権限を持てる。ロールを使えるのを自分のリポジトリの main だけにしているのは、そのため
- 2つのロールの名前は、`web-games-online-*` の外にしてある（実行ロールを作る権限で、自分のポリシーを書き換えられないように）
- GitHub のトークンの sub は、名前の形（`repo:オーナー/リポジトリ:…`）か、ID の形（`repo:オーナー@ID/リポジトリ@ID:…`）で届くので、どちらも受け付ける
- IAM を作るので、組織の SCP で止められることがある。そのときは、止められた操作をエラーから確かめる

**作り直すとき**

OIDC プロバイダは、アカウントにすでに `token.actions.githubusercontent.com` のプロバイダがあれば作らない（`aws iam list-open-id-connect-providers` で確かめる）。

```sh
aws cloudformation deploy \
  --template-file template/github-oidc.yaml \
  --stack-name netplay-github-oidc \
  --region ap-northeast-1 --profile <プロフィール>
```

ロールのスタックと、GitHub の Secret `AWS_DEPLOY_ROLE_ARN`（出力の `RoleArn`）は、次のスクリプトでまとめて作る。

```sh
scripts/setup-github-deploy.sh <プロフィール>
```

**気をつけること**

- 一度 `--role-arn` を付けてデプロイすると、そのスタックは以後も CloudFormation 用のロールを使う。手元からの `npm run deploy:server` も同じロールで動くので、権限が足りなければ失敗する。そのときは、エラーに出た操作を `github-deploy.yaml` に足して、ロールのスタックをデプロイし直す
- CloudFormation 用のロールは `web-games-online/` の下の成果物しか読めない。`server/samconfig.toml` の `s3_prefix = "web-games-online"` を外すと、Lambda の更新が s3:GetObject で断られて元に戻る

## 開発

必要なもの：Node.js 22 以上（通し試験には Google Chrome も）。web-games の直下で実行する。

```bash
npm ci

# テスト
npm test -w packages/netplay-kit

# 通し試験の例（ヘッドレス Chrome で2人分のページを動かす。公開の部屋の一覧から入る流れと、観戦も確かめる）
node packages/netplay-kit/examples/e2e.mjs

# ポートを変えるとき（画面・テスト用サーバー・Chrome のリモートデバッグ）
WEB_PORT=8191 PORT=8192 CHROME_PORT=9371 node packages/netplay-kit/examples/e2e.mjs
```

### 手元で全ゲームを動かす

テスト用サーバーは、直下の `npm run dev:online`（`startMultiDevServer`）で、全ゲームを1つのポートで動かす。既定のポートは 8787。ほかのサーバーと同時に動かすときは、`PORT=8788 npm run dev:online` のようにポートを変え、画面は `?server=ws://localhost:8788` を付けて開く。招待URLにも `?server=` が残るので、招待された側も同じサーバーにつながる。

### テストの道具

```js
import { createTestServer } from 'netplay-kit/server/testing.js';
import game from '../server/src/game-definition.js';

const server = createTestServer(game);              // 時刻は server.clock.now で進められる
const [a, b] = await server.createRoom(['あお', 'みどり']);
await a.send('start');
await b.send('solved', { round: 1 });
expect(a.last('state').view.round.winner).toBe(1);
const b2 = await server.reconnect(b);               // 同じ席につなぎ直す
expect(server.store.writes).toBe(...);              // 保存・読み込みの回数も数えられる
```

### 通し試験の道具

`tools/chrome.mjs` の `launchChrome()` で Chrome を起動し、`openPage(url)` で開いたページに `eval`・`waitFor`・`goto`・`shot` を使う。使い方は `examples/e2e.mjs` を参照。音は既定で消す（`--mute-audio`。headless でも鳴るため）。音を確かめたいときは `launchChrome({ mute: false })` にする。 `port: 0` で空いているポートを Chrome に選ばせる。CI（Linux で環境変数 `CI` がある）では、サンドボックスを切る引数を自動で足す。DevTools のイベントは `chrome.listeners` で受け取る。Chrome を使う道具（`scripts/layout-check.mjs`、sound の `tools/measure.mjs` など）も、この起動を使う。

`chrome.close()` は Chrome の終了を待ち（5秒で止まらなければ SIGKILL。`launchChrome({ killTimeout })` で変えられる）、一時的なユーザーデータのディレクトリを消す。`finally` で必ず呼ぶ。close を呼ばずに node が終わったとき（`process.exit`・未処理の例外）も、起動した Chrome を止める。ただし Ctrl+C などのシグナルで止めたときは残ることがあるので、`pgrep -fl 'remote-debugging-port=<番号>'` で確かめる。`port`（既定 9333）がすでに使われていると、残った Chrome につながらないよう、エラーにする。同時に動かす試験では、別々の `port` を渡す。

## 変更の履歴

- 1.19.0：ゲームごとに最後に遊んだ時刻 `t|<ゲーム>`（結果を受け付けたときのサーバーの時計、ミリ秒）を残し、`GET /stats` の `games.<ゲーム>.lastPlayedAt` で返す（それより前の記録だけなら null）。入口のページの「最近遊んだゲーム」が使う。サーバーだけの変更で、ゲームへの同期は要らない
- 1.20.0：遊んだ履歴（`play-history.js`）。受け付けた結果1つにつき、人ごとに1件を別のテーブル（`pk` = `USER#<名前>`、`sk` = `<13桁の時刻>#<ゲーム>#<記録の id から作った短い id>`）に残す。`DynamoStatsStore(table, client, { historyTableName })`（`handler.js`・`server/src` は環境変数 `HISTORY_TABLE_NAME`）が、数を足せたとき（＝初めての記録だけ）に Put する。トランザクションには入れないので、履歴が書けなくても数は失わない（ログに `history_failed`）。`createStatsHandler` は保存先が `history`・`historySummary` を持てば `GET /history?name=&from=&to=&cursor=&limit=`（新しい順、続きは `cursor`）と `GET /history/summary?name=&by=month|day&from=&to=`（日本時間の月・日ごと、ゲームごとの回数。サーバーで数える）を受ける。`MemoryStatsStore` も持つ。`POST /results` の本文の `players`・`cpus` は任意。サーバーだけの変更で、ゲームへの同期は要らない
- 1.21.0：`netplay-lobby.js` に `loadDeployedServerUrl`・`createServerUrlGetter(game)` を足した。配備先の URL を、各ゲームの `online-config.js` に書かず、サイトの直下の `online-url.js`（`globalThis.DEPLOYED_SERVER_URL`）から、`js/netplay/` の3つ上として読む。手元（localhost・`file:`）と `?server=` のときは読まず、なくても止まらない。ゲームへの同期が要る
- 1.22.0：ロビー（`netplay-lobby.js`）の並びを入れ替えた。「CPUを追加」は参加者の一覧の直下（全幅の1行）、「ゲーム開始」は設定の下に1つだけ、「別のゲームで遊ぶ」は開始の下（部屋を出るの上）。CPU を足す対象（一覧）の隣、よく使う操作ほど上、というふうに寄せた。DOM の `data-act`・`data-ref` は変えず、`data-ref="cpu-row"` を足しただけ。ゲームへの同期が要る
- 1.23.0：切断したまま戻らない席を、残った人が CPU に替えられるようにした（「切断した席」の節）。サーバー：`takeoverSeat`・席の `disconnectedAt`・定義の `disconnectGraceMs`、`lobby` に `disconnectGraceMs`・`takeoverable`・`players[].disconnectedAt`（足しただけで、既存の項目は変えない）。画面：NetplayLobby の通知、`net.takeoverSeat(seat)`、接続が切れているときの `net.leave()` は、つなぎ直して token で参加し直してから退出を送る（届くまで参加情報を消さない。3回続けて失敗したら、これまでどおり消して閉じる）。ゲームの定義の変更は要らない。ゲームへの同期が要る
- 1.23.0（続き）：`server/cpu-takes-over.js` の `cpuTakesOver({ isOver, cpuLevel })` を足した（抜けた席を CPU が引き継ぐ `onPlayerGone` を作る。サーバー側のみ。ゲームへの同期は要らない）
- 1.23.0（続き）：`server/http-utils.js`（readBody・makeReply・corsHeaders・ipKeyOf・sha256）と `server/rate-limit.js`（claimRateInput・claimRateInMemory）を足した。stats-handler と、server/src の feedback・dex（とその保存先）が、本文の読み取り・返事・回数の上限・IP の印を共有する（サーバー側のみ。挙動は変えない。ゲームへの同期は要らない）
- 1.23.0（続き）：取りこぼしの修正（通信の形は変えない）。サーバー：すでに部屋にいる接続が `create`・別の部屋への `join` を送ると、先に前の部屋を出る（同じ部屋へ token なしで `join` すると `already_in_room`）／切断の片付けが保存のぶつかりで終わらなかったときは `disconnect_conflict` のログを残す／送信が 410 で失敗した接続は、その操作のあとで切断と同じ片付けをする。画面：`NetplayClient.dispose()`（つなぎ直し・タイマー・`visibilitychange` を止める。参加情報は残す）を `NetplayLobby.close()` が呼ぶ／つなぎ直しの間隔は失敗のたびに倍（最大30秒）。tools/chrome.mjs：DevTools の要求に30秒の上限、ソケットが閉じたら待っている要求を reject。ゲームへの同期が要る
- 1.23.0（続き）：対戦の途中で抜けた席（`players[].left`。切断から CPU に替えた席を含む）は、対戦の記録（回数・勝ち負け・順位・相手ごとの記録）を付けず、残った人の相手ごとの記録にも入れない（サーバーの `matchRecord` のみ。通信の形・画面は変えない。ゲームへの同期は要らない）
- 1.23.1：画面：「手元のページか」の判定を `NetplayClient.isLocalPage()` の1か所にまとめた。ゲームへの同期が要る
- 1.23.2：画面：保存した参加情報（localStorage。ゲームごと・共有とも）に保存した時刻 `savedAt` を付け、2日（サーバーの部屋の期限と同じ）を過ぎたものは読まずに消す（番号が使い回された他人の部屋に、古い参加情報で入らないため。時刻のない古い保存はそのまま使う）。部屋にいる間は、1時間ごとに時刻を新しくする。サーバー：知らない名前・読み込めなかった名前のゲームの定義を、キャッシュに覚えない。画面：記録の送信（`flushResults`）は、送り先の URL が違うときの 403・404 を、形が違うという断りとみなさず、待ち行列に残す（400・422 などは今までどおり消す）。README：`carryOver` は席の番号でなく参加者の id で持つよう明記。ゲームへの同期が要る
- 1.23.3：サーバー：送るメッセージが 100KB を超えるとき（`type: 'state'` の `view.events` が大きいとき）、`message-size.js` の `fitMessage` が出来事の古い側を捨てて収める（API Gateway の WebSocket は1メッセージ 128KB まで。トランプ系のゲームは出来事ごとに全体の状態を付けるので、対戦が進むと超えて届かなかった）。縮めたら `send_shrunk`、413 で断られて1件に縮めて送り直すときは `send_too_large` を1行ログに残す。手元のサーバー・`createTestServer` も同じ縮め方をする。同期するファイルに `message-size.js` を追加。ゲームへの同期が要る（`RoomService.send` が失敗を捨てる点は別の担当が直す）
- 1.23.3：サーバー：誰もいなくなった部屋の期限を短くした（人間の席がすべて退出済みでつながっている観戦者もない部屋は1分、ロビーで全員が切断しているだけの部屋は10分。対戦中・対戦後の切断は今までどおり `roomTtlSeconds`）／1つの接続が部屋を作れるのは1分に5回まで（超えると `create_limit`）。切断中に CPU に替えられた席の token だけで `join` すると、`not_member` でなく `seat_taken` を返す（足しただけ）。画面：`seat_taken` を受けたら参加情報を消し、つなぎ直さずに `seatTaken` を発火して接続を閉じる。NetplayLobby はエラーを出したあと `onExit` へ戻る。ゲームへの同期が要る
- 1.23.4：画面（NetplayLobby）：部屋を作る・部屋に入る操作のあと、「つないでいます」の画面を挟まず、最初から部屋の画面（lobby）を出す（返事が届くまでは自分の名前と「部屋を作っています…」を出し、操作は「やめる」だけ。届くと同じ画面の中身が入れ替わる）。入口の名前を、保存した名前（ログイン名）と違うものに変えると、記録が新しい名前から数え直しになることを知らせる（名前の変更は、ここで入れ直して部屋を作る・入るときに保存される）。ゲームへの同期が要る
- 1.24.0：オンライン対戦は人間同士にした（#135）。CPU は人数合わせで、人間の席が `minHumans`（定義の項目。既定 2。1人用の同時競争は 1 を宣言する。maxPlayers が 1 のゲームは既定 1）未満の部屋では `start`（と、`rematch: 'ready'` の自動開始）を断る（サーバー：`need_humans`。自動開始は黙って始めない）。`lobby` に `minHumans` を足し、画面（NetplayLobby）は、人間が足りないとき「ゲーム開始」を押せなくして「ほかの人が入るまで始められません（CPU は数合わせです）」を出す。すでに始まっている対局は、切断した席を CPU に替えた結果として人間が1人になっても続く（開始の検査だけ。対局後の再戦は人間が足りなければ始められない）。test-kit の testOnline に「人間1人＋CPU では始められない」を足した。ゲームへの同期が要る（人間1人で始めるゲーム（minPlayers 1 など）は `minHumans: 1` を宣言する）
- 1.25.0：画面（NetplayLobby）：操作を送った時点で `onPending(controller)` を呼ぶ（任意。対戦中だけ。返事が届くまで `controller.awaitingResponse` が true で、届くと `onUpdate`）。独自の online-controller.js を持っていたゲームを NetplayLobby に寄せるときに、「返事を待つ間は自分の番として扱わない・送信中を出す」表示を、ゲーム側でつけられるようにした。通信の形・ほかの画面は変えない。ゲームへの同期は要らない（使うゲームだけ）
- 1.26.0：画面（NetplayLobby）：ロビーの設定に `type: 'multi'`（複数を選ぶ。`options` の `note`・`tag`、`presets`、`min`、`summary`）を足した。使うカードのセットを複数選ぶドミニオンのように、1つ選ぶボタン列では書けない設定を、独自のロビーを持たずに出すため。既存の設定（`type` なし）の見た目と挙動は変えない。通信の形は変えない。ゲームへの同期は要らない（使うゲームだけ）
- 1.27.0：記録の API（`stats-handler.js`）：①書き込む API（`POST /results`・`PUT /favorites`）に、1 IP・1日 1000 件の上限（超えたら 429。数える項目は `RATE#<日（UTC）>#<IP の印>`、`rate-limit.js` の `claimRate`。`DynamoStatsStore`・`MemoryStatsStore` に `claimRate` を足した。`claimRate` を持たない保存先は数えない）。②`POST /rename`（本文 `{ from, to }`。パスワードなし。旧名の記録（数・お気に入り・履歴）を新しい名前へ移す）。本体は1回の `TransactWrite`（新名へ Put・旧名の Delete・30日の写し `MOVED#<旧キー>`）、履歴は 25 件ずつ pk を付け替え、約6秒で打ち切って `done: false` を返す（同じ本文で呼び直すと続きから進む）。新しい名前にすでに記録があれば 409、1 IP・1日 20 回まで（429）。保存先に `renameUser` を足した（`DynamoStatsStore`・`MemoryStatsStore`）。上限は `createStatsHandler({ limits: { writes, renames } })` で差し替えられる。`dev-server.js` は接続元の IP を渡す。サーバーだけの変更で、ゲームへの同期は要らない（`user-stats.js` は変えていない。名前を変える画面は入口のページ `scripts/portal/`）。AWS：`POST /rename` のルートの追加が要る（`server/template.yaml`）
- 1.29.0：サーバー：みんなの順位（`GET /stats/online` と保存先の `onlineTotals`）と、記録の印の別テーブル（`RESULT_TABLE_NAME`）をやめた。利用者ごとの数と遊んだ履歴の記録は変わらない。画面側の部品は変わらない
- 1.28.0：サーバー：切断の片付けを保存のぶつかりで諦めた席を、あとの 410 の片付けで拾う／token で別の部屋へ移ると前の部屋を出る／入れない部屋への `join` では今いる部屋を出ない／router は知らない名前のゲームを覚えない／`lobby.leaveEffect` と定義の `leaveEffect`／切断の猶予は対戦の開始から数え直す。画面：抜けた記録を古い版で埋める／公開したページの `?server=`・`?stats=` は手元のサーバーだけ／記録の API の URL を `online-url.js` から読む／抜けた席の扱いに合わせた文／期限の切れた共有の参加情報を起動時に消す。ゲームへの同期が要る
- 1.30.0：サーバー：①切断中にホストがゲームを変えても、token が席か観戦者のものなら、元のゲームの接続から部屋に戻れる（画面は `lobby.game` を見て移る）／②記録の API は、どんなゲームの名前の記録も読める。`createStatsHandler({ knownGames })` を渡すと、`POST /results` は一覧にない名前を 400 で断り、`PUT /favorites` は除く（保存済みの名前は残す。web-games の一覧は `scripts/build-server.mjs` が入れる）／③残っている人の席がない部屋では CPU を進めない／④保存がぶつかったときは8回まで試し、やり直す前に 10〜50 ミリ秒の乱数の待ちを入れる（`RoomService` の `retryWait` で差し替える。テストの道具は待たない）。同期：サーバー側を写す道（`--server-dir`）をなくした。画面側の部品は変わらないので、ゲームへの同期は要らない
- 1.31.0：画面：返事を待つ間に「やめる」と、あとから入口が開いたり部屋を作ったりするのを直した／前の部屋の参加情報があれば、`open()` で先に戻るのを試し、入口の「戻る」で退出しない／返事のない接続を ping で見つけて捨てる／つなぎ直しの `join` の時間切れと送り直し、`roomLost`／切断中に送るたびに接続しない（`net.isReady()`）／切断中の退出が、次の部屋の参加情報を消さない／部屋を作る返事の時間切れ（`createAndEnter`）／ホストのロビーで、切断から `disconnectGraceMs` がたった人にも「外す」を出す。ゲームへの同期が要る
- 1.32.0：画面：切断した席の通知を［待つ］で閉じても、切れたままなら60秒後に出し直す
- 1.33.0：`cpuTakesOver` の `onLeave` と、`leaveEffect: 'resign'`（自分で部屋を出たら負け。切断した席を替えたときは CPU が引き継ぐ）。`leaveEffect` は、部屋の設定を受け取る関数でも書ける。ゲームへの同期が要る
- 1.34.0：`leaveEffect: 'lose'`（投了のないゲームで、自分で部屋を出たら部屋の側で負けにする。「退出で決着」の節）。サーバー：`room.forfeit`、`lobby` に `forfeit`（足しただけ）、記録は出た席が負け。画面：残った人に決着の窓を出し、退出の確認の文を足した。ゲームへの同期が要る
- 1.35.0：退出で決着した対戦の盤面を見ている間、画面の下に、終わったことと［もう一度］・［部屋を出る］を出す。サーバーの変更はない。ゲームへの同期が要る
- 1.36.0：相手が部屋を出て決着した窓を出すとき、ゲームが開いている `<dialog>`（選ぶ窓・遊び方など）を閉じる。決着の窓が後ろに隠れて押せなかった。サーバーの変更はない。ゲームへの同期が要る
- 1.37.0：つなぎ直し・CPU に替えるの知らせを、ゲームが開いている `<dialog>` の手前に出して押せるようにする。対戦中は画面が消えないようにする（Screen Wake Lock。10分何も届かなければ放す）。サーバーの変更はない。ゲームへの同期が要る
- 1.37.1：再戦のとき、前の対戦の終局のビューのまま `onStart` を呼んで、結果の窓が次の対戦に残ることがあったのを直す（新しい対戦のビューが届くまで待つ）。サーバーの変更はない。ゲームへの同期が要る
- 1.38.0：招待の QR コード／通信の形の番号（`protocol`）が画面より新しいときの「読み込み直してください」／画面を離れている間に対戦が進んだときの知らせ（state に `step`・`catchup` を足した）。足しただけで、前の版の画面はそのまま動く。サーバーの配備と、ゲームへの同期が要る
- 1.39.0：画面：同じ強さの CPU に3回続けて負けた（勝った）ら、結果の窓で強さを1段下げる（上げる）のを勧める（`user-stats.js`）。サーバーの変更はない。ゲームへの同期が要る
- 1.40.1：設定の選択肢が多いとき（持ち時間の6つなど）、1文字ずつ縦に折れずに、次の行へ回る。見た目だけ
- 1.40.0：①観戦の入口：観戦できるゲームは、ロビーの入口に対戦中の部屋が並び、押すと観戦で入る。`rooms` に `spectatable`、定義に `canSpectate`（足しただけ）。②対戦後の部屋に新しい人が `join` すると、ロビーに戻して迎える（抜けた人の代わりや招待し直した人が入れる。前は `already_started`）。③つながりの知らせ：つなぎ直しは部屋に戻るまで出す／対戦中の返事が遅いと「送信中…」／相手の切断が3秒続くと名前を出す／ロビーのボタンは、返事を待つ間は同じ操作を重ねて送らない。前の版の画面・サーバーとの組み合わせでも遊べる（前の版のサーバーでは観戦の入口が出ないだけ）。サーバーの配備と、ゲームへの同期が要る
- 1.41.0：サーバー：定義に `maxPlayersFor(settings)`（部屋の設定で変わる人数の上限）。書かなければ今までどおり。サーバーの配備だけが要り、ゲームへの同期は要らない
- 1.42.0：画面：観戦中は、結果の窓の「もう一度」（`id="again"`）を隠す（`<html>` に `np-spectating` を付ける）。サーバーの変更はない。ゲームへの同期が要る
- 1.43.0：画面：切れている間に部屋がなくなった・席が CPU に替わったときは、タイトルに戻したうえで、入口に理由を出す／観戦している対局の画面の上端に「観戦中」の札を出す。サーバーの変更はない。ゲームへの同期が要る
- 1.44.0：画面：対戦中にほかの人が部屋を出たら、「〇〇さんが部屋を出ました」（CPU が引き継ぐゲームは「部屋を出たので、CPU が続けます」）を、相手の切断の知らせと同じ場所に5秒出す。対戦の始め・つなぎ直した直後・終局と同時には出さない。サーバーの変更はない。ゲームへの同期が要る
