/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・コウ・アゲハマ。ファントム碁では相手の石が入っていない）だけを見て決める
 * 乱数はゲームのものを使わず、盤から作ったシードを使う（同じ局面なら同じ手）
 *
 * 強さはプレイアウトの回数で決める（engine.js の MCTS）。盤が大きいほど1回が重いので、回数を減らす
 * - パス：相手がパスしたあと、今終わっても勝っているならパスする。探索でパスが一番良いときもパスする
 * - 投了：つよいで、中盤を過ぎて勝つ見込みがほとんどないとき
 * - やさしい：ほとんど合法手からの無作為（読まない。自分の目は埋めない。打てる所がなければパス）。1割強だけ、プレイアウト 300回の読みで指す
 * - 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 * - 死に石を決める段階では、人の指定にそのまま同意する（確定する）
 * - ペア碁：味方も相手も1手ずつ、同じ読みで打つ（相談はしない）。人が味方の組の CPU は投了しない
 * - 2手ずつ：読み（engine.js）が、同じ色が続けて打つ順で進める。1子ずつ決める
 * - 石取り：勝ちになる取りはすぐ打つ。読みは、先に決めた数を取ったほうを勝ちとする。投了はしない
 * - ファントム碁：見えない相手の石を数の分だけ無作為に置いた盤を何通りか作り、それぞれを読んで、点ごとの読みの回数を足して選ぶ。投了はしない
 * 持ち時間があるときは、残りの時間から1手に使う時間を決め（clock.js の cpuBudget）、読みをその時間で打ち切る（時間切れにならない）
 */

import { search, boardSeed } from './engine.js';
import { scoreJapanese, legalMoves, neighbors, tryMove, WHITE } from './rules.js';
import { createRandom } from './random.js';
import { estimateDead } from './game.js';
import { createGameView } from './game-view.js';
import { cpuBudget } from './clock.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const PLAYOUTS = {
    easy: { 9: 300, 13: 300, 19: 300 },
    normal: { 9: 2000, 13: 1500, 19: 1500 },
    strong: { 9: 7000, 13: 5000, 19: 4000 }
};
// オンラインのペア碁は、人の番になるまで CPU の手を続けて計算するので、つよいの試し打ちを減らす（ふつうより多いまま）
export const ONLINE_PAIR_PLAYOUTS = { ...PLAYOUTS, strong: { 9: 5000, 13: 2600, 19: 2000 } };
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });
const RESIGN_LEVELS = ['strong'];
const RESIGN_RATE = 0.05;
const MAX_MS = 12000;   // 安全弁。ふつうは回数で終わる
const THINK_SHARE = 0.7;   // 1手の時間のうち、読みに使う割合（残りは死に石の見込み・手を見せる間・やり取りの分）

export const isCpuTurn = (game) => game.actors().some(seat => game.players[seat]?.isCPU);

// CPU が動く席（死に石を決める段階では、確定していない CPU の席）
export const cpuSeat = (game) => game.actors().find(seat => game.players[seat]?.isCPU);

// 今2人ともパスで終わったときの、color から見た点差
function passScore(view, color) {
    const { komi, torus } = view.options;
    const dead = estimateDead(view.board, view.size, komi, torus);
    const { diff } = scoreJapanese(view.board, view.size, { dead, prisoners: view.prisoners, komi, torus });
    return color === 1 ? diff : -diff;
}

// 持ち時間があるとき、CPU（手番の席）がこの1手に使ってよい時間。時計なし・時計が止まっているときは null
// 残りの手数は、盤の広さの半分から打った手数の半分を引いて見込む（少なくとも20手）
export function clockBudget(view) {
    const clock = view.clock;
    if (!clock || clock.running === null || clock.running === undefined) return null;
    const moves = Math.max(20, Math.round(view.size * view.size * 0.5 - view.moveNumber / 2));
    return cpuBudget(clock.config, clock.sides[clock.running], { moves });
}

// 読みを打ち切る時間
const thinkMs = (view) => {
    const budget = clockBudget(view);
    return budget === null ? MAX_MS : Math.max(10, Math.min(MAX_MS, Math.floor(budget * THINK_SHARE)));
};

// online：オンライン対戦のサーバーから呼ぶとき
export function think(view, level = 'normal', { online = false } = {}) {
    const size = view.size;
    const table = online && view.options.pair ? ONLINE_PAIR_PLAYOUTS : PLAYOUTS;
    const playouts = table[normalizeLevel(level)][size];
    const late = view.moveNumber >= size * size * 0.45;
    return search({
        board: view.board, size, toPlay: view.toPlay, ko: view.ko, komi: view.options.komi, placed: view.placed,
        lastMove: view.lastMove ? view.lastMove.sq : -1, passes: view.passes, ply: view.moveNumber,
        goal: view.options.capture ?? 0, captured: [0, view.prisoners[1], view.prisoners[2]],
        turn: view.turn ?? null, torus: Boolean(view.options.torus)
    }, { playouts, seed: boardSeed(view.board, view.moveNumber * 7 + view.toPlay), maxMs: thinkMs(view), allowPass: late || view.passes > 0 });
}

// 合法手から無作為に1つ（自分の目は埋めない）。打てる所がなければ null
function randomMove(view) {
    const { board, size, toPlay: color } = view;
    const around = neighbors(size, view.options.torus);
    const moves = legalMoves(board, size, color, view.ko, view.options.torus).filter(sq => !around[sq].every(n => board[n] === color));
    if (!moves.length) return null;
    const random = createRandom(boardSeed(board, view.moveNumber * 11 + color) >>> 0);
    return moves[Math.floor(random() * moves.length)];
}

// 石取りで、打てばその場で勝ちになる点。なければ null
function winningCapture(view) {
    const { board, size, toPlay: color, ko, prisoners, options } = view;
    const { torus } = options;
    const sq = legalMoves(board, size, color, ko, torus).find(p => prisoners[color] + tryMove(board, size, p, color, ko, torus).captured.length >= options.capture);
    return sq ?? null;
}

// ファントム碁：読む盤の数と、1つの盤のプレイアウトの数
const PHANTOM_READS = { normal: { samples: 4, playouts: 400 }, strong: { samples: 8, playouts: 700 } };
const PHANTOM_PASS_MOVE = 0.6;    // 相手のパスを、黒がそのまま受けるようになる手数（盤の点の数との比）
const PHANTOM_LAST_MOVE = 1.3;    // この手数からはパスする（盤の点の数との比）
const PHANTOM_MAX_REFUSED = 12;   // 1手番に打てない点がこれだけ続いたらパスする

// 見えている盤に、まだ分からない相手の石を無作為に置いた盤（取りや自殺手になる置き方はしない）
function guessBoard(view, random) {
    const { size, toPlay: color } = view;
    const enemy = 3 - color;
    let board = [...view.board];
    let left = view.placed[enemy] - view.prisoners[color] - view.known.length;
    const free = board.map((c, sq) => (c || view.refused.includes(sq) ? -1 : sq)).filter(sq => sq >= 0);
    while (left > 0 && free.length) {
        const [sq] = free.splice(Math.floor(random() * free.length), 1);
        const res = tryMove(board, size, sq, enemy);
        if (!res.ok || res.captured.length) continue;
        board = res.board;
        left--;
    }
    return board;
}

function decidePhantom(view, level) {
    const { board, size, toPlay: color, refused } = view;
    const points = size * size;
    const pass = { type: 'pass' };
    // 相手がパスしたら受ける（コミのある白はいつでも。黒は中盤から）
    if (view.passes > 0 && (color === WHITE || view.moveNumber >= points * PHANTOM_PASS_MOVE)) return pass;
    if (view.moveNumber >= points * PHANTOM_LAST_MOVE || refused.length >= PHANTOM_MAX_REFUSED) return pass;
    const around = neighbors(size);
    const open = board.map((c, sq) => sq).filter(sq => !board[sq] && !refused.includes(sq) && !around[sq].every(n => board[n] === color));
    if (!open.length) return pass;
    const seed = boardSeed(board, view.moveNumber * 17 + color + refused.length * 101) >>> 0;
    const random = createRandom(seed);
    const anywhere = () => ({ type: 'move', sq: open[Math.floor(random() * open.length)] });
    const read = PHANTOM_READS[level];
    if (!read) return anywhere();
    const allowed = new Set(open);
    const votes = new Map();
    const maxMs = Math.max(10, Math.floor(thinkMs(view) / read.samples));
    for (let i = 0; i < read.samples; i++) {
        const guess = guessBoard(view, random);
        const result = search({
            board: guess, size, toPlay: color, ko: -1, komi: view.options.komi, placed: view.placed,
            lastMove: -1, passes: 0, ply: view.moveNumber, goal: 0, captured: [0, view.prisoners[1], view.prisoners[2]], turn: null, torus: false
        }, { playouts: read.playouts, seed: (seed + i * 7919) >>> 0, maxMs, allowPass: false });
        for (const child of result.children) {
            if (allowed.has(child.move)) votes.set(child.move, (votes.get(child.move) ?? 0) + child.n);
        }
    }
    let best = null;
    votes.forEach((n, sq) => { if (best === null || n > votes.get(best)) best = sq; });
    return best === null ? anywhere() : { type: 'move', sq: best };
}

export function decide(view, level = 'normal', { online = false } = {}) {
    level = normalizeLevel(level);
    if (view.over) return null;
    if (view.phase === 'scoring') return view.agreed[view.you] ? null : { type: 'confirm' };
    const size = view.size;
    const color = view.toPlay;
    // 長すぎる対局は、パスで終わらせる（三コウなどで終わらない形の安全弁）
    if (view.moveNumber >= size * size * 2.5) return { type: 'pass' };
    if (view.options.phantom) return decidePhantom(view, level);
    const capture = view.options.capture ?? 0;
    if (capture) {
        if (view.passes > 0 && view.prisoners[color] > view.prisoners[3 - color]) return { type: 'pass' };
        const sq = winningCapture(view);
        if (sq !== null) return { type: 'move', sq };
    } else if (view.passes > 0 && passScore(view, color) > 0) return { type: 'pass' };
    if (level === 'easy' && createRandom(boardSeed(view.board, view.moveNumber * 13 + color) >>> 0)() >= EASY_SENSIBLE) {
        // 相手がパスしたら、人が終わらせたいのだから、やさしいはパスで受ける（人がパスし続けても終わらない、を避ける）
        if (view.passes > 0) return { type: 'pass' };
        const sq = randomMove(view);
        return sq === null ? { type: 'pass' } : { type: 'move', sq };
    }
    const result = think(view, level, { online });
    const humanMate = view.pair && view.pair.members[view.you].some(member => !member.isCPU);
    if (!capture && !humanMate && RESIGN_LEVELS.includes(level) && view.moveNumber > size * size * 0.4 && result.winrate < RESIGN_RATE) return { type: 'resign' };
    if (result.move < 0) return { type: 'pass' };
    // 相手がパスしたあと、パスしても形勢が変わらないならパスする
    if (!capture && view.passes > 0) {
        const pass = result.children.find(ch => ch.move < 0);
        const best = result.children[0];
        if (pass && pass.n > 0 && pass.q >= best.q - 0.03) return { type: 'pass' };
    }
    return { type: 'move', sq: result.move };
}

// CPU の番なら1つ進める。進めたら true
// elapsed：持ち時間があるとき、この手番に CPU がかけた時間（考える前までの分。考えた時間は足して記録する）
// 時間を使い切っていたら、時間切れで終える（死に石を決める段階は時計が止まっている）
export function runCpuStep(game, { elapsed = 0, online = false } = {}) {
    const seat = cpuSeat(game);
    if (seat === undefined) return false;
    const view = createGameView(game, seat);
    const started = Date.now();
    let command = null;
    try {
        command = decide(view, game.players[seat].cpuLevel ?? 'normal', { online });
    } catch (error) {
        console.error(error);
    }
    return applyDecision(game, seat, command, elapsed + (Date.now() - started));
}

// 決めた操作を送る。決められなかった・断られたときは、いちばん単純な答え（パスか確定）で進める
export function applyDecision(game, seat, command, elapsed = 0) {
    if (game.isFlagged(elapsed)) return game.timeout(game.clockSeat(), elapsed);
    if (command && game.applyCommand(seat, command, elapsed)) return true;
    return game.applyCommand(seat, game.phase === 'scoring' ? { type: 'confirm' } : { type: 'pass' }, elapsed);
}

// ヒント：人の手番に、CPU（ふつうの読み）が選ぶ手（打つ点かパス）を返す。その席のビューで読むので、隠れた石は使わない
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.phase !== 'play') return null;
    const view = createGameView(game, seat);
    if (view.over || !view.myTurn) return null;
    // ヒントは持ち時間に関係なく、いつもと同じだけ読む
    return decide({ ...view, clock: null }, 'normal');
}
