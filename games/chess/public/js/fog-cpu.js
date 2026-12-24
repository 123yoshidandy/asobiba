/**
 * 霧の CPU（DOM に依存しない）
 * ビューにあるもの（見えている盤 board・最後に見た相手の駒 memory・指せる手 moves）だけで考える
 * 読み（engine.js）は使わず、指したあとの盤を1手分だけ比べる：取る駒の価値、相手に取られる駒の価値、広がる視界、前進
 *
 * - やさしい：ほとんど無作為（王が取れるときも、読んだ回だけ取る）
 * - ふつう：点に迷いを足し、ときどき無作為に指す
 * - つよい：点のいちばん高い手
 */

import { attacksFrom } from './game-view.js';

const VALUE = { p: 1, n: 3.1, b: 3.3, r: 5, q: 9, k: 200 };
const FOG_LEVELS = { easy: { sensible: 0.15, noise: 2 }, normal: { slip: 0.35, noise: 1.2 }, strong: { noise: 0.15 } };
const HILL = [27, 28, 35, 36];

const colorOf = (code) => (code === code.toUpperCase() ? 0 : 1);
const indexOf = (name) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
const distance = (a, b) => Math.max(Math.abs((a % 8) - (b % 8)), Math.abs(Math.floor(a / 8) - Math.floor(b / 8)));
const hillDistance = (i) => Math.min(...HILL.map(h => distance(i, h)));

// 見えている駒に、覚えている相手の駒を足した盤
const believed = (view) => view.board.map((code, i) => code || view.memory?.[i] || '');

// 手を指したあとの盤（キャスリングは、ルークも動かす）
function apply(board, move) {
    const next = [...board];
    const from = indexOf(move.from);
    const to = indexOf(move.to);
    const piece = next[from];
    const row = Math.floor(from / 8) * 8;
    if (piece.toLowerCase() === 'k' && (move.castle || Math.abs((to % 8) - (from % 8)) === 2) && Math.floor(to / 8) * 8 === row) {
        const short = to > from;
        const rook = piece === 'K' ? 'R' : 'r';
        let rookAt = next[to] === rook ? to : -1;
        for (let c = short ? 7 : 0; rookAt < 0 && c !== from % 8; c += short ? -1 : 1) if (next[row + c] === rook) rookAt = row + c;
        next[from] = '';
        if (rookAt >= 0) next[rookAt] = '';
        next[row + (short ? 6 : 2)] = piece;
        next[row + (short ? 5 : 3)] = rook;
        return next;
    }
    // アンパッサン：斜めに空いた升へ進むポーンは、横のポーンを取る
    if (piece.toLowerCase() === 'p' && (from % 8) !== (to % 8) && !next[to]) next[row + (to % 8)] = '';
    next[from] = '';
    next[to] = move.promo ? (colorOf(piece) === 0 ? move.promo.toUpperCase() : move.promo) : piece;
    return next;
}

function scoreMove(view, board, move) {
    const color = view.you;
    const from = indexOf(move.from);
    const to = indexOf(move.to);
    const piece = board[from].toLowerCase();
    const target = move.castle ? '' : view.board[to];
    const captured = target && colorOf(target) !== color ? target.toLowerCase() : null;
    if (captured === 'k') return 10000;
    const next = apply(board, move);
    if (view.goal === 'hill' && piece === 'k' && HILL.includes(to)) return 9000;

    // 升ごとの、利いている相手のいちばん安い駒と、自分の駒が利いている升
    const attacked = new Map();
    const covered = new Set();
    let enemyKing = -1;
    for (let i = 0; i < 64; i++) {
        const code = next[i];
        if (!code) continue;
        if (colorOf(code) === color) {
            attacksFrom(next, i).forEach(s => covered.add(s));
            continue;
        }
        const type = code.toLowerCase();
        if (type === 'k') enemyKing = i;
        for (const s of attacksFrom(next, i)) attacked.set(s, Math.min(attacked.get(s) ?? Infinity, VALUE[type]));
    }
    // 相手がこの番で取れる、いちばん大きい損
    let loss = 0;
    let threatened = 0;
    for (let i = 0; i < 64; i++) {
        const code = next[i];
        if (!code || colorOf(code) !== color || !attacked.has(i)) continue;
        const type = code.toLowerCase();
        const value = VALUE[type];
        const cost = type === 'k' || !covered.has(i) ? value : Math.max(0, value - attacked.get(i));
        loss = Math.max(loss, cost);
        threatened += cost;
    }

    let score = (captured ? VALUE[captured] : 0) - loss - threatened * 0.1;
    if (move.promo) score += VALUE[move.promo] - 1;
    score += covered.size * 0.04;
    // 前へ出る（ポーンと小駒）。王は、中央が勝ちの遊び方でなければ、始めの段に残す
    const forward = (color === 0 ? 1 : -1) * (Math.floor(from / 8) - Math.floor(to / 8));
    if (piece === 'p') score += 0.12 * forward;
    if (piece === 'n' || piece === 'b') score += 0.15 * forward;
    if (piece === 'k') {
        if (view.goal === 'hill') score += (hillDistance(from) - hillDistance(to)) * 1.2;
        else if (!move.castle) score -= 0.5;
        else score += 0.6;
    }
    // 見えない升へ踏み込んだ大きい駒は、そこで取り返されるかもしれない
    const home = color === 0 ? 7 - Math.floor(to / 8) : Math.floor(to / 8);
    if (home >= 4 && !captured) score -= VALUE[piece] * 0.06;
    if (enemyKing >= 0 && piece !== 'k') score += (distance(from, enemyKing) - distance(to, enemyKing)) * 0.08;
    return score;
}

export function chooseFogMove(view, level, random, { slip = true } = {}) {
    const moves = view.moves;
    if (!moves.length) return null;
    const opt = FOG_LEVELS[level] ?? FOG_LEVELS.normal;
    const pick = (m) => ({ from: m.from, to: m.to, promo: m.promo ?? null });
    const any = () => pick(moves[Math.floor(random() * moves.length)]);
    if (opt.sensible !== undefined && random() >= opt.sensible) return any();
    const board = believed(view);
    const scored = moves.map(m => ({ m, score: scoreMove(view, board, m) }));
    const win = scored.find(s => s.score >= 9000);
    if (win) return pick(win.m);
    if (slip && opt.slip && random() < opt.slip) return any();
    let best = null;
    for (const s of scored) {
        const value = s.score + random() * opt.noise;
        if (!best || value > best.value) best = { m: s.m, value };
    }
    return pick(best.m);
}

// 引き分けを受けるか。取った駒の差で負けているとき、または長い対局で互角のとき
export function fogWantsDraw(view) {
    const sum = (list) => list.reduce((s, c) => s + (c === 'k' ? 0 : VALUE[c]), 0);
    const diff = sum(view.captured[view.you]) - sum(view.captured[1 - view.you]);
    return diff <= -3 || (view.ply >= 80 && Math.abs(diff) <= 1);
}
