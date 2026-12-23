# docs の案内

web-games（あそびば）の開発の文書。ゲームを足す・直すときは、下の「何をするとき」から読む文書を選ぶ。リポジトリの全体の説明と使い方は、直下の [README.md](../README.md)。

## 何をするとき、どれを読むか

| するとき | 読むもの |
|---|---|
| 新しいゲームを足す | [architecture.md](architecture.md)（構成と手順。取り込みの道具は `scripts/integrate-game.mjs`）→ [standards.md](standards.md)（備えるもの）→ [testing.md](testing.md) |
| ルール・CPU・ヒントのコードを書く | [architecture.md](architecture.md) |
| 共通の部品（`packages/`）の写しを同期する・直す | [architecture.md](architecture.md) の「共通部品の写し」と、各部品の README |
| オンライン対戦を入れる・直す | [online.md](online.md) → `packages/netplay-kit/README.md` |
| 画面の崩れ・スマホ・PWA・見た目と文言 | [mobile-and-layout.md](mobile-and-layout.md) |
| 変えたものを確かめる・CI の失敗を調べる | [testing.md](testing.md) |
| 遊び方（ヘルプ）を整える | [help-tabs.md](help-tabs.md)・[help-pictures.md](help-pictures.md) |

## 文書の一覧

| 文書 | 中身 |
|---|---|
| [architecture.md](architecture.md) | 全体の構成、ロジックと画面の分け方、シード付きの乱数と記録の再現、CPU（強さ3段階）、ヒント、共通部品の写し、新しいゲームを足す手順 |
| [online.md](online.md) | オンライン対戦の作り。netplay-kit・サーバー・ゲームの定義・部屋とロビー・CPU の引き継ぎ・隠れた情報・時間切れ・記録の送り方 |
| [mobile-and-layout.md](mobile-and-layout.md) | スマホ対応（ズームとスクロール・縦横・PWA・タップ）、見た目と文言の指針、layout-check の見方 |
| [testing.md](testing.md) | ゲームのテスト、標準・ゲームをまたぐ確認、ヘッドレス Chrome での確かめ、online-e2e、CI（Test・Layout Check・Pages・Deploy Server） |
| [standards.md](standards.md) | ゲームの標準。全ゲームが備える項目の定義・判定の方法・宣言の書き方、画面の検査の決まり |
| [server-merge.md](server-merge.md) | 全ゲームで1つのオンライン対戦のサーバーの仕組み、AWS の手順・コマンド、部屋をゲームに縛らない設計 |
| [user-stats.md](user-stats.md) | 利用者ごとの記録（名前だけのログイン）、遊んだ履歴、お気に入り、記録の API |
| [feedback.md](feedback.md) | GitHub のアカウントなしで要望・不具合を送る仕組みと、準備の手順 |
| [shared-dex.md](shared-dex.md) | ポケモンいえるかな の共有図鑑（1つだけ）の API と、配備の手順 |
| [help-tabs.md](help-tabs.md) | 遊び方をタブに分ける部品（`packages/help-tabs`）の、ゲームへの当て方 |
| [help-pictures.md](help-pictures.md) | 遊び方の図の入れ方（決まり・場面の選び方・大きさ・色覚への配慮・確かめ方） |

## 共通部品の README

仕様は、各部品の README にある。

| 部品 | 読むとき |
|---|---|
| [netplay-kit](../packages/netplay-kit/README.md) | ゲームの定義、メッセージ、NetplayClient、ロビー、AWS への配備 |
| [sound](../packages/sound/README.md) | BGM の書き方、共通の効果音と当て方、「サウンド」のボタン |
| [motion](../packages/motion/README.md) | 駒やカードの動き、CPU を動き終わってから進める待ち |
| [random](../packages/random/README.md) | シード付きの乱数 |
| [review-kit](../packages/review-kit/README.md) | 終局のあとに手順を見返す部品 |
| [cpu-level](../packages/cpu-level/README.md) | CPU の強さの id と、古い id の読み替え |
| [storage](../packages/storage/README.md) | localStorage の安全な読み書き（loadJson・saveJson・removeItem） |
| [pwa](../packages/pwa/README.md) | service worker の本体と、画面側の手伝い |
| [help-tabs](../packages/help-tabs/README.md) | 遊び方のタブ |
| [clock](../packages/clock/README.md) | 対局時計 |
| [puzzle-kit](../packages/puzzle-kit/README.md) | 論理パズルの共通の画面・早解き・CPU、種類をゲームにする手順 |
