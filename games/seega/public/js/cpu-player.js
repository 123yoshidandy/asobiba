/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手持ち・合法手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。ただし、自分が勝てる手があるときは必ず指す。1割強だけ、2手読みに大きな迷いを足して指す
 * - ふつう：2手読み（自分の手と相手の返し）に、小さな迷い
 * - つよい：置く間は2手に、置き終わりの形の先読み（残りを seed 付きの無作為で仮に埋めて、動かす段階の最初を3手読む）を足す。動かす間は必ず4手、局面の上限まで深く（7手まで）
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, decode, WIN, PLACE, REMOVE } from './engine.js';
import { CENTER } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { positionHash, LINES, capturedBy } from './rules.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 2, placeDepth: 1, noise: 90 },
    // slip：読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
    normal: { depth: 2, placeDepth: 1, noise: 12, slip: 0.55 },
    strong: { depth: 4, maxDepth: 7, nodeLimit: 60000, placeDepth: 2, noise: 6 }
};
// つよいが、前に出た局面に戻る手から引く点（引き分けになりにくくする）
const REPEAT_PENALTY = 80;
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

// つよいが置くときの先読みの設定：仮に埋める回数・動かす段階を読む深さ・点の重み
const ROLLOUTS = 6;
const ROLLOUT_DEPTH = 3;
const ROLLOUT_WEIGHT = 1;
const cpuSeed = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return seed >>> 0;
};
const cpuRandom = (view) => createRandom(cpuSeed(view));

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

// ビューから、読みの部品に渡す局面を作る（白は先手の席、黒は後手の席）
export function positionOf(view) {
    const white = view.firstSeat ?? 0;
    return {
        board: view.board,
        hand: [view.hands[white], view.hands[1 - white]],
        color: view.current === white ? 1 : 2,
        chain: view.chain ?? -1
    };
}

export function think(view, level = 'normal') {
    return analyze(positionOf(view), LEVELS[normalizeLevel(level)]);
}

// 読みの手の符号を、操作に直す
const commandOf = (code) => {
    const { from, to } = decode(code);
    if (from === PLACE) return { type: 'place', pt: to };
    if (from === REMOVE) return { type: 'remove', pt: to };
    return { type: 'move', from, to };
};

// 合法手からの無作為（自分が勝てる手があれば、それを指す）
function randomCommand(view, random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    const { place, moves, remove } = view.legal;
    const winning = winningCommand(view);
    if (winning) return winning;
    if (view.step === 'place') {
        const m = pick(place);
        return m ? { type: 'place', pt: m.pt } : null;
    }
    if (view.step === 'remove') {
        const m = pick(remove);
        return m ? { type: 'remove', pt: m.pt } : null;
    }
    const m = pick(moves);
    return m ? { type: 'move', from: m.from, to: m.to } : null;
}

// 1手で勝てる手（読みの1手目で見つかる）
function winningCommand(view) {
    const { scored } = analyze(positionOf(view), { depth: 1 });
    const win = scored.find(x => x.score > WIN / 2);
    return win ? commandOf(win.code) : null;
}

// その手を指すと、前に出た局面（動かす段階）に戻るか。取らずに動かす手だけを見る（取れば盤は変わり、番は続くか移る）
function repeats(view, code, seen) {
    const { from, to } = decode(code);
    if (from === PLACE || from === REMOVE) return false;
    const mover = view.board[from];
    const next = [...view.board];
    next[from] = 0;
    next[to] = mover;
    // 取れる手は、盤が変わるので戻らない
    const foe = 3 - mover;
    if (LINES[to].some(({ near, far }) => next[near] === foe && next[far] === mover)) return false;
    return seen.has(positionHash(next, 1 - view.current, null));
}

// つよいが置くときの先読み：置いたあと、残りの置く手を無作為（seed 付き）に何通りか仮に埋め、
// 動かす段階の最初の局面を 3 手読んで、その点の平均を取る。置く間は取れず、読み切れないので、置き終わりの形の良し悪しを標本で見る
function rolloutScore(view, code, random) {
    const { to } = decode(code);
    const me = view.current === (view.firstSeat ?? 0) ? 1 : 2;
    let total = 0;
    for (let k = 0; k < ROLLOUTS; k++) {
        const board = [...view.board];
        board[to] = me;
        const hand = [view.hands[view.firstSeat ?? 0], view.hands[1 - (view.firstSeat ?? 0)]];
        hand[me - 1]--;
        const empty = [];
        board.forEach((v, i) => { if (!v && i !== CENTER) empty.push(i); });
        for (let i = empty.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [empty[i], empty[j]] = [empty[j], empty[i]];
        }
        // 白（先手）から交互に。いま me の次から続ける
        let color = 3 - me;
        let at = 0;
        while (hand[0] > 0 || hand[1] > 0) {
            if (hand[color - 1] > 0) {
                board[empty[at++]] = color;
                hand[color - 1]--;
            }
            color = 3 - color;
        }
        // 置き終わったあとは、先手（白）が動かす
        const { scored } = analyze({ board, hand: [0, 0], color: 1, chain: -1 }, { depth: ROLLOUT_DEPTH });
        const best = scored.length ? Math.max(...scored.map(x => x.score)) : 0;
        total += me === 1 ? best : -best;
    }
    return total / ROLLOUTS;
}

// 駒を取れる、動かす手があるか
const canCapture = (view) => view.legal.moves.some(({ from, to }) => {
    const board = [...view.board];
    const color = board[from];
    board[from] = 0;
    board[to] = color;
    return capturedBy(board, color, to).length > 0;
});

export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    if (!view.step) return null;
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (level === 'easy' && random() >= EASY_SENSIBLE) return randomCommand(view, random);
    const { scored } = think(view, level);
    if (!scored.length) return null;
    // 見落とし。駒が取れる手があるときと、勝ちが読めたときは、読みに任せる
    if (opt.slip && !canCapture(view) && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) return commandOf(safe[Math.floor(random() * safe.length)].code);
    }
    let best = null;
    let bestScore = -Infinity;
    if (level === 'strong' && view.step === 'place' && ROLLOUTS > 0) {
        scored.forEach(x => { x.score += ROLLOUT_WEIGHT * rolloutScore(view, x.code, createRandom((cpuSeed(view) ^ Math.imul(x.code + 1, 0x9E3779B1)) >>> 0)); });
    }
    const seen = level === 'strong' && view.seen?.length ? new Set(view.seen) : null;
    scored.forEach(({ code, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * opt.noise) - (seen && !decided && repeats(view, code, seen) ? REPEAT_PENALTY : 0);
        if (value > bestScore) {
            bestScore = value;
            best = code;
        }
    });
    return commandOf(best);
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// 読みが答えを返さなかったときの、合法手の先頭
function fallbackCommand(view) {
    const { place, moves, remove } = view.legal;
    if (view.step === 'place') return place.length ? { type: 'place', pt: place[0].pt } : null;
    if (view.step === 'remove') return remove.length ? { type: 'remove', pt: remove[0].pt } : null;
    return moves.length ? { type: 'move', from: moves[0].from, to: moves[0].to } : null;
}

// CPU の番なら1手（置く・動かす・取り除くの1操作）打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = fallbackCommand(view);
    return fallback !== null && game.applyCommand(seat, fallback);
}
