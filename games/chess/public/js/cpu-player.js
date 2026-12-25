/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（開始の局面と指した手）だけを見て決める。霧では指した手がビューにないので、別の考え方（fog-cpu.js）にする
 * ゲームに乱数はなく、CPU の判断にもゲームの乱数は使わない。迷いを足すときは、ビューから作った別の乱数を使う（同じ局面なら同じ手）
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。1割強だけ、1手先＋取り合いを読んで指す（それでも駒をただで取られる手を指す）
 * - ふつう：3手先まで（局面 2万まで）。点に少し迷いを足す。ただし見落としがある（ときどき点を使わず、詰まされない手から
 *   無作為に指す。勝ちが読めたときは読みに任せる。ヒントは見落とさない）
 * - つよい：局面 15万まで深く（ふつうの局面で7手ほど）
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 * 局面の上限は、スマホで1手が数秒以内に収まるように決めた（README に測った値を書く）
 * 持ち時間があるときは、残りの時間から1手に使う時間を決め（clock.js の cpuBudget）、読みをその時間で打ち切る（時間切れにならない）
 */

import { createRandom } from './random.js';
import { createGameView, duckSquares } from './game-view.js';
import { chooseDuckMove, duckWantsDraw } from './duck-cpu.js';
import { search, positionFrom, MATE } from './engine.js';
import { antiSearch } from './anti-cpu.js';
import { moveToUci } from './rules.js';
import { cpuBudget } from './clock.js';
import { chooseFogMove, fogWantsDraw } from './fog-cpu.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { progressiveMove, progressiveWantsDraw } from './progressive-cpu.js';

const DEFAULT_MAX_MS = 8000;
const THINK_SHARE = 0.7;   // 1手の時間のうち、読みに使う割合（残りは手を見せる間と、やり取りの分）

export { CPU_LEVELS };
export const LEVELS = {
    // slip：読みの良し悪しを使わず、詰まされない手から無作為に選ぶ割合
    easy: { maxDepth: 1, nodeLimit: 20000, scoreAll: true, noise: 220, nullMove: false },
    normal: { maxDepth: 3, nodeLimit: 20000, scoreAll: true, noise: 35, slip: 0.55 },
    strong: { maxDepth: 30, nodeLimit: 150000 }
};
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 王の競走は王の安全を両方見るぶん1局面が重いので、読む局面の数を抑える（1手 300ms が目安）
const RACE_NODES = 60000;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });
// 引き分けの提案に答えるための読み
const DRAW_THINK = { maxDepth: 30, nodeLimit: 40000 };

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1);
    for (const ch of view.fen) seed = Math.imul(seed ^ ch.charCodeAt(0), 0x165667B1);
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => {
    const seat = game.actors()[0];
    return seat !== undefined && !!game.players[seat]?.isCPU;
};

// 持ち時間があるとき、CPU（手番の席）がこの1手に使ってよい時間。時計なしは null
export function clockBudget(view) {
    const clock = view.clock;
    if (!clock || clock.running === null || clock.running === undefined) return null;
    return cpuBudget(clock.config, clock.sides[clock.running], { moves: 30 });
}

// 読みを打ち切る時間
const thinkMs = (view, base = DEFAULT_MAX_MS) => {
    const budget = clockBudget(view);
    return budget === null ? base : Math.max(10, Math.min(base, Math.floor(budget * THINK_SHARE)));
};

export function think(view, level = 'normal') {
    let opt = LEVELS[normalizeLevel(level)];
    const racing = view.variant === 'racing';
    if (racing) opt = { ...opt, nodeLimit: Math.min(opt.nodeLimit, RACE_NODES) };
    const { pos, keys } = positionFrom(view.startFen, view.uci, view.goal, view.drops, view.double, racing);
    return searchFor(view)(pos, { ...opt, maxMs: thinkMs(view) }, keys);
}

// 負けたほうが勝ちは、点の付け方も取り方の決まりも違うので、別の読み（anti-cpu.js）
const searchFor = (view) => (view.goal === 'anti' ? antiSearch : search);

// slip: false で見落としをしない（ヒント）
export function chooseMove(view, level = 'normal', { slip = true } = {}) {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (view.fog) return chooseFogMove(view, level, random, { slip });
    if (view.variant === 'duck') return chooseDuckMove(view, level, random, { slip });
    if (view.progressive) {
        // ヒントは、つよいの読みで出す
        const picked = progressiveMove(view, slip ? level : 'strong', random);
        return picked ? moveOf(picked) : null;
    }
    if (level === 'easy' && view.moves.length && random() >= EASY_SENSIBLE) {
        // 読まずに、合法手から無作為に選ぶ
        const m = view.moves[Math.floor(random() * view.moves.length)];
        return { from: m.from, to: m.to, promo: m.promo ?? null };
    }
    const result = think(view, level);
    if (!result.move) return null;
    let move = result.move;
    // 見落とし。勝ちが読めたときは、読みに任せる
    let missed = null;
    if (slip && opt.slip && result.scored && !result.scored.some(s => s.score > MATE - 200) && random() < opt.slip) {
        const safe = result.scored.filter(s => s.score > -MATE + 200);
        if (safe.length) missed = safe[Math.floor(random() * safe.length)].move;
    }
    if (missed !== null) move = missed;
    else if (result.scored && opt.noise) {
        let bestValue = -Infinity;
        result.scored.forEach(({ move: m, score }) => {
            // メイトが決まる手・決まってしまう手には迷いを足さない
            const decided = Math.abs(score) > MATE - 200;
            const value = score + (decided ? 0 : random() * opt.noise);
            if (value > bestValue) {
                bestValue = value;
                move = m;
            }
        });
    }
    return moveOf(move);
}

// 読みの指し手を、操作の形にする
function moveOf(move) {
    const uci = moveToUci(move);
    if (uci[1] === '@') return { from: uci.slice(0, 2).toLowerCase(), to: uci.slice(2), promo: null };
    return { from: uci.slice(0, 2), to: uci.slice(2, 4), promo: uci[4] ?? null };
}

// 引き分けの提案を受けるか。CPU から見て形勢が悪いか、長い対局で互角なら受ける。やさしいは少し不利でなければ受ける
export function wantsDraw(view, level = 'normal') {
    if (view.fog) return fogWantsDraw(view);
    if (view.variant === 'duck') return duckWantsDraw(view, normalizeLevel(level));
    if (view.progressive) return progressiveWantsDraw(view, normalizeLevel(level));
    const { pos, keys } = positionFrom(view.startFen, view.uci, view.goal, view.drops, view.double, view.variant === 'racing');
    // 手番は提案した側なので、点を裏返して CPU から見た点にする
    const score = -searchFor(view)(pos, { ...DRAW_THINK, maxMs: thinkMs(view) }, keys).score;
    if (normalizeLevel(level) === 'easy') return score < 50;
    if (score <= -150) return true;
    return view.ply >= 60 && Math.abs(score) <= 30;
}

export function decide(view, level = 'normal', options = {}) {
    if (view.over || view.actor !== view.you) return null;
    if (view.drawOffer !== null) return { type: wantsDraw(view, level) ? 'acceptDraw' : 'declineDraw' };
    const move = chooseMove(view, level, options);
    return move ? commandOf(move) : null;
}

// ビューの指し手の形（打つ手は from が 'n@'）から、操作を作る
export function commandOf({ from, to, promo, duck }) {
    if (from.endsWith('@')) return { type: 'drop', piece: from[0], to };
    return { type: 'move', from, to, ...(promo ? { promo } : {}), ...(duck ? { duck } : {}) };
}

// ヒント：自分の番に、CPU（ふつう。見落としなし）が選ぶ手（引き分けの提案への答えも含む）。手は打たない
export function suggest(view) {
    return decide(view, 'normal', { slip: false });
}

// CPU の番なら1手打つ（引き分けの提案への答えも含む）。打てたら true
// elapsed：持ち時間があるとき、この手番に CPU がかけた時間（考える前までの分。考えた時間は足して記録する）
// 時間を使い切っていたら、時間切れで終える
export function runCpuStep(game, { elapsed = 0 } = {}) {
    if (!isCpuTurn(game)) return false;
    const seat = game.actors()[0];
    const view = createGameView(game, seat);
    const started = Date.now();
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    return applyDecision(game, seat, view, command, elapsed + (Date.now() - started));
}

// 決めた操作を送る。断られたら、いちばん単純な答え（最初の合法手か、提案を断る）で必ず進める
export function applyDecision(game, seat, view, command, elapsed = 0) {
    if (game.isFlagged(elapsed)) return game.timeout(seat, elapsed);
    if (command && game.applyCommand(seat, command, elapsed)) return true;
    if (game.drawOffer !== null) return game.applyCommand(seat, { type: 'declineDraw' }, elapsed);
    const first = view.moves[0];
    if (!first) return false;
    const duck = view.variant === 'duck' ? duckSquares(view, first.from, first.to, first.promo)[0] : null;
    return game.applyCommand(seat, commandOf({ ...first, duck }), elapsed);
}
