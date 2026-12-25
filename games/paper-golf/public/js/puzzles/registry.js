// packages/puzzle-kit 0.12.3 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * このゲームのパズルの種類（1つのゲームに1種類。ゲームの js/game.js の type）
 * 問題の組・記録・オンラインでは、問題に種類の id を付けて持つ（getType で引く）
 *
 * 種類（js/puzzles/<id>/index.js の default export）の形。DOM に触れるのは render だけ（サーバーとテストも同じファイルを読む）
 *   id            英小文字とハイフン（フォルダの名前と同じ）。保存・記録・オンラインで使うので、決めたら変えない
 *   name          名前（日本語）
 *   rules         遊び方の文（1段落ずつの配列）
 *   controls      操作の説明（1文。遊び方に全文を出す）
 *   controlsShort （なくてもよい）盤の上の欄に出す、1行の短い操作の説明（全角22字ほどまで。なければ controls を省略記号で切る）
 *   answerNote    （なくてもよい）遊び方の最後の一文。解き方が何通りもある種類は差し替える（既定は「どの問題も、答えは1つに決まります。」）
 *   hintTarget    （なくてもよい）遊び方の、ヒントで光るものの名前（既定は「次に決まるマス」）
 *   retry         （なくてもよい）true なら、手数を競う種類として、結果に「同じ問題をもう一度」を出す（解き直しは記録に数えない）
 *   retryRecords  （なくてもよい）true なら、解き直しも追加の記録欄（records）には数える（問題が条件で1つに決まる種類。最短には数えない）
 *   pickSeed(difficulty)  （なくてもよい）画面で選んだ条件の問題のシード（null ならランダム）。フリーの「はじめる」「もう1問」で使う
 *   variants      （なくてもよい）盤の種類（対角線・霧の中など）。あれば、タイトルと部屋の設定に欄が出て、最短・自己ベストを種類ごとに分ける
 *                 { label, options: [{ id, label }], seed(id, seed), of(seed) }
 *                   options     先頭が既定（ふつうの盤）。id は記録の鍵に使うので、決めたら変えない
 *                   seed        既定でない種類の問題のシード（2^32 以上の、種類ごとに離れた所に置く。seed は 2^31 未満）
 *                   of          シードから種類の id を引く（seed の逆。ふつうの盤のシードなら既定の id）
 *   coop          （なくてもよい）true なら、部屋の設定に「遊び方：早解き／協力」の欄が出る。協力は、同じ盤を全員で埋める
 *                 状態が「マスの数の長さの配列」だけのオブジェクトで、先頭の配列がマスの値（0 は空き）の種類にだけ付ける。
 *                 render は update の options.owners（マスごとの、値を入れた人の席番号。だれでもなければ -1）を印で描く
 *   difficulties  { easy, normal, hard } のそれぞれの説明（「5×5」など。難しさの名前は共通）
 *   cpuSecondsPerStep  CPU（ふつう）がヒント1つ分の手にかける秒数の目安
 *   examples      （なくてもよい）遊び方の図にする、ルールの例の小さな盤面の配列（4〜8場面）。1つずつ
 *                 { puzzle, state, caption, verdict, rule, highlight, solved, size }
 *                   puzzle・state  問題と状態の形（小さく手で書く。解が1つでなくてよい）
 *                   caption        説明の行（1〜2文）。verdict は 'ok'（○ よい）か 'ng'（✕ だめ）か、なし（ただの説明）
 *                   rule           rules の何段落目のあとに置くか（0 から。なければ最後）
 *                   highlight      光らせるマス（hint の cells と同じ形）。solved: true なら check で解けている例
 *                   size           盤面の入れ物の [幅, 高さ]（px。既定 120×120。幅は 180 まで）
 *                 'ok' は check の errors が空、'ng' は errors があるか解けていない（testPuzzleType で確かめる）
 *   generate(seed, difficulty)        問題（JSON にできる値。答えとシードは入れない）。同じ引数なら同じ問題。解は必ず1つ
 *   solve(puzzle, limit = 2)          { count（limit まで数えた解の数）, solution（1つ目の解を「状態」の形で。なければ null）}
 *   initialState(puzzle)              何も書いていない状態（JSON にできる値）
 *   applyInput(puzzle, state, input)  入力を当てた新しい状態。state は書き換えない。何も変わらない・おかしい入力なら state をそのまま返す
 *   check(puzzle, state)              { solved, errors }。ルールだけで判定する（オンラインでサーバーが、端末から届いた状態を確かめる）
 *                                     state がおかしな形でも投げずに { solved: false, errors: [] } を返す
 *   hint(puzzle, state)               次の一手 { input, cells, message }（input は applyInput に渡せる形、cells は光らせるマス）。解けていれば null
 *                                     まちがいがある状態からでも、ヒントを当て続ければ必ず解ける
 *                                     理由を示せず答えだけのときは answerOnly: true（紙に、そのことを足して書く）
 *   records       （なくてもよい）追加の記録欄（手数・押した数など。小さいほど良い整数）。あれば、解いたときに端末へ最少を覚え、結果に出す
 *                 { storageKey, key(puzzle), metrics, measure(puzzle, state) }
 *                   storageKey  保存の名前（ゲームの STORAGE_PREFIX の後ろ。例 'best' → 'sokoban.best'）。形は { <key>: 値 }（metrics が2つ以上なら値は配列）
 *                   key(puzzle) 記録を分ける鍵（同じ問題・同じ盤の大きさなら同じ文字列）
 *                   metrics     [{ id, label }]（label は結果に出す名前。例 { id: 'steps', label: '手数' }）
 *                   measure(puzzle, state)  解けた状態の値の配列（metrics と同じ順・同じ長さ。0 以上の整数）
 *   stages        （なくてもよい）ステージ（面1・面2…）の並び [{ difficulty, seed, label? }]。（0.4.0 から画面には出ない。定義だけ残す）
 *                 1面は generate(seed, difficulty) の問題。クリア済みは <頭>.stages に覚える（stages.js）。難しさごとにまとめて並べる
 *   randomInput(puzzle, state, random)  試験用のでたらめな入力（random は [0, 1) の乱数の関数）
 *   render(container, puzzle, state, { onInput, readOnly })
 *                                     盤面を描き、{ update(state, { highlight, errors, solved }), destroy() } を返す
 *                                     入力は onInput(input) で知らせるだけで、状態は変えない（画面の側が applyInput して update を呼ぶ）
 *                                     highlight のマスには class="recommended" を付ける。CSS は common/dom.js の injectStyle で入れる
 */

import game from '../game.js';

export const PUZZLE_TYPE = game.type;
export const PUZZLE_TYPES = [game.type];

export const getType = (id) => (id === PUZZLE_TYPE.id ? PUZZLE_TYPE : null);

// 難しさ（どの種類も同じ3段階）
export const DIFFICULTIES = [
    { id: 'easy', label: 'やさしい' },
    { id: 'normal', label: 'ふつう' },
    { id: 'hard', label: 'むずかしい' }
];
export const DIFFICULTY_IDS = DIFFICULTIES.map(d => d.id);
export const difficultyLabel = (id) => DIFFICULTIES.find(d => d.id === id)?.label ?? id;
