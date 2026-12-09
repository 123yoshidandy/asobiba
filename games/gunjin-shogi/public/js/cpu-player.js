/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（createGameView）だけを見て決める。相手の駒の種類は、ぶつかって分かる結果と、動き方からしか知らない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。同じ点の手の選び分けは、ビューから作った別の乱数で決める
 * （配置の乱数は、配置もコマンドとして記録されるので再現には関わらない）
 *
 * 強さ
 * - やさしい：85% は合法手から無作為。残りの 15% だけ、ふつうと同じ考え方で選ぶ。配置も無作為
 * - ふつう：相手の駒の種類を、全体の内訳（21枚）と動き方（動いた駒は地雷でも軍旗でもない、2マス以上動けば騎兵・戦車・飛行機）から見積もり、
 *   取り合いの損得の期待値と、動かした先の危なさ、自分の軍旗に迫る駒の有無で手を選ぶ。軍旗は奥の段に置き、地雷で守る
 * - つよい：ふつうに加えて、審判の結果から、駒ごとの種類の候補を絞る。たとえば「少将が負けた駒」は大将・中将か地雷に絞られ、
 *   「工兵で取れた駒」は地雷に絞られる。絞った候補と、駒の総数から、駒ごとの確率を求める。動かない駒の位置（奥の段は軍旗・地雷が多い）も使う
 *   強い駒には、スパイや同格の駒で当たろうとする
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import {
    TYPES, TYPE_IDS, ARMY, ZONE_SIZE, COLS, CELLS, reachFrom, resolveClash, outcomeOf, forwardOf, rowOf, colOf, zoneCells,
    CPU_LEVELS, normalizeLevel
} from './rules.js';

export { CPU_LEVELS, normalizeLevel };
// やさしいは、ほとんど合法手から無作為に選ぶ。この割合だけ、ふつうの選び方をする
export const EASY_SENSIBLE = 0.15;

// 点の重み（scripts/cpu-match.mjs で勝率を比べて決めた）
export const TUNING = { gunki: 400, flagDefense: 700, attackProb: 0.5, flagAttackProb: 0.45, advance: 1.5, back: -3 };
// 強さごとの違い：safety は動かした先の危なさを見る重み、look は動かした先から次に攻め込める見込みの重み、noise は点の揺らぎ
export const LEVEL_TUNING = { normal: { safety: 0, look: 0, noise: 6 }, strong: { safety: 1, look: 0.25, noise: 3 } };

// 駒を取ったり失ったりしたときの損得（強い駒ほど大きい）
const VALUE = {
    taisho: 100, chujo: 80, shojo: 65, taisa: 50, chusa: 40, shosa: 32, taii: 25, chui: 20, shoi: 14,
    kihei: 18, sensha: 32, hikoki: 42, kohei: 28, jirai: 22, spy: 40, gunki: TUNING.gunki
};
const N = TYPE_IDS.length;
const INDEX = Object.fromEntries(TYPE_IDS.map((id, i) => [id, i]));
const KINDS = ['step', 'rider', 'tank', 'flyer'];
// 動き方ごとの代表の種類と、その動き方の種類の一覧
const KIND_REP = { step: 'taisho', rider: 'kihei', tank: 'sensha', flyer: 'hikoki' };
const KIND_TYPES = Object.fromEntries(KINDS.map(k => [k, TYPE_IDS.filter(t => TYPES[t].move === k).map(t => INDEX[t])]));
// 結果の表：OUTCOME[攻め手][守り手] = 'attacker' | 'defender' | 'tie'
const OUTCOME = Object.fromEntries(TYPE_IDS.map(a => [a, TYPE_IDS.map(d => resolveClash(a, d))]));

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul((view.you ?? 0) + 1, 0x85EBCA6B);
    view.board.forEach((id, i) => { if (id >= 0) seed = Math.imul(seed ^ (id * 31 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const cpuActor = (game) => game.actors().find(seat => game.players[seat]?.isCPU) ?? null;
export const isCpuTurn = (game) => !game.isOver() && cpuActor(game) !== null;

// ---- 配置 ----

/**
 * 席 seat の配置（陣のマスの昇順の種類の並び）を作る。style: 'random'（無作為）か 'solid'（軍旗を奥に置き、地雷で守る）
 */
export function makeLayout(rand, seat, style = 'solid') {
    const cells = zoneCells(seat);
    if (style === 'random') return shuffled(ARMY, rand);
    // 陣の中の段：0 前、1 真ん中、2 奥
    const depthOf = (i) => {
        const zoneRow = Math.floor(i / COLS);
        return seat === 0 ? zoneRow : 2 - zoneRow;
    };
    const free = Array.from({ length: ZONE_SIZE }, (_, i) => i);
    const layout = Array(ZONE_SIZE).fill(null);
    const take = (i, type) => {
        layout[i] = type;
        free.splice(free.indexOf(i), 1);
    };
    const at = (depth, col) => cells.findIndex((_, i) => depthOf(i) === depth && i % COLS === col);
    // 軍旗：奥の段の、端でも真ん中でもよい。1列目から7列目のどこか
    const flagCol = Math.floor(rand() * COLS);
    const flag = at(2, flagCol);
    take(flag, 'gunki');
    // 地雷：軍旗のすぐ近く（左右と、1つ前）から2つ
    const near = [at(2, flagCol - 1), at(2, flagCol + 1), at(1, flagCol)].filter(i => i >= 0 && free.includes(i));
    shuffled(near, rand).slice(0, 2).forEach(i => take(i, 'jirai'));
    while (ARMY.filter(t => t === 'jirai').length > layout.filter(t => t === 'jirai').length) {
        const rest = free.filter(i => depthOf(i) >= 1);
        take(rest[Math.floor(rand() * rest.length)], 'jirai');
    }
    // 残りの駒は、強い駒や動ける駒ほど前に、弱い駒や工兵は奥寄りに（少し揺らす）
    const frontness = { taisho: 0.9, chujo: 0.3, shojo: 0.2, taisa: 0.1, chusa: 0.5, shosa: 0.5, taii: 0.8, chui: 1, shoi: 1.2, kihei: 0.4, sensha: 0.2, hikoki: 0.3, kohei: 1.4, spy: 1.1 };
    const rest = [...ARMY];
    ['gunki', 'jirai', 'jirai'].forEach(t => rest.splice(rest.indexOf(t), 1));
    const order = shuffled(rest, rand).map(t => ({ t, k: frontness[t] + rand() * 0.9 })).sort((a, b) => a.k - b.k);
    const spots = free.map(i => ({ i, k: depthOf(i) + rand() * 0.9 })).sort((a, b) => a.k - b.k);
    order.forEach((piece, n) => { layout[spots[n].i] = piece.t; });
    return layout;
}

function shuffled(list, rand) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// ---- 相手の駒の種類の見積もり ----

/**
 * 相手の駒ごとに、種類の確率を求める。戻り値：Map(駒の ID → 長さ16の確率の配列)
 * 動き方から絞り込み、strong なら審判の結果と動かない駒の位置も使う。そのうえで、種類ごとの総数に合うよう確率を調整する
 */
export function estimate(view, me, level) {
    const strong = level === 'strong';
    const enemy = view.pieces.filter(p => p.seat !== me);
    const known = new Map(view.pieces.filter(p => p.seat === me).map(p => [p.id, p]));
    const w = new Map();
    enemy.forEach(p => {
        const row = Array(N).fill(1);
        if (p.moved) {
            row[INDEX.jirai] = 0;
            row[INDEX.gunki] = 0;
        } else if (strong) {
            // 動いていない駒：奥の段は軍旗・地雷が多く、前の段は少ない
            const zoneRow = Math.floor((p.id % ZONE_SIZE) / COLS);
            const back = p.seat === 1 ? zoneRow === 0 : zoneRow === 2;
            const front = p.seat === 1 ? zoneRow === 2 : zoneRow === 0;
            row[INDEX.gunki] = back ? 4 : front ? 0.1 : 1;
            row[INDEX.jirai] = back ? 1.6 : front ? 0.6 : 1.3;
        }
        if (p.reach >= 3) KINDS.filter(k => k !== 'flyer').forEach(k => KIND_TYPES[k].forEach(i => { row[i] = 0; }));
        else if (p.reach === 2) KIND_TYPES.step.forEach(i => { row[i] = 0; });
        w.set(p.id, row);
    });
    if (strong) {
        view.clashes.forEach(c => {
            const mineAttacks = c.seat === me;
            const mine = known.get(mineAttacks ? c.attackerId : c.defenderId);
            const row = w.get(mineAttacks ? c.defenderId : c.attackerId);
            if (!mine || !row) return;
            for (let i = 0; i < N; i++) {
                if (!row[i]) continue;
                const outcome = mineAttacks ? outcomeOf(mine.type, TYPE_IDS[i]) : outcomeOf(TYPE_IDS[i], mine.type);
                if (outcome !== c.outcome) row[i] = 0;
            }
        });
    }
    // 総数に合わせる（行の和を1、列の和を総数にする調整を繰り返す）
    const ids = enemy.map(p => p.id);
    const total = TYPE_IDS.map(t => TYPES[t].count);
    for (let round = 0; round < 24; round++) {
        for (let i = 0; i < N; i++) {
            let sum = 0;
            ids.forEach(id => { sum += w.get(id)[i]; });
            if (sum > 0) ids.forEach(id => { w.get(id)[i] *= total[i] / sum; });
        }
        ids.forEach(id => {
            const row = w.get(id);
            const sum = row.reduce((s, v) => s + v, 0);
            if (sum > 0) for (let i = 0; i < N; i++) row[i] /= sum;
        });
    }
    // 矛盾して全部 0 になった駒は、動き方だけの見積もりに戻す
    ids.forEach(id => {
        const row = w.get(id);
        if (row.some(v => v > 0)) return;
        const p = view.pieces.find(q => q.id === id);
        for (let i = 0; i < N; i++) row[i] = (p.moved && (i === INDEX.jirai || i === INDEX.gunki)) ? 0 : total[i];
        const sum = row.reduce((s, v) => s + v, 0);
        for (let i = 0; i < N; i++) row[i] /= sum;
    });
    return w;
}

// 自分の駒の種類 type が、確率 p の相手の駒に攻め込んだときの結果：{ ev: 損得の期待値, win, lose, tie }
function attackOutcome(type, p) {
    let win = 0;
    let lose = 0;
    let tie = 0;
    let ev = 0;
    const mine = VALUE[type];
    const row = OUTCOME[type];
    for (let i = 0; i < N; i++) {
        const q = p[i];
        if (q < 0.0005) continue;
        const gain = VALUE[TYPE_IDS[i]];
        if (row[i] === 'attacker') {
            win += q;
            ev += q * gain;
        } else if (row[i] === 'defender') {
            lose += q;
            ev -= q * mine * 1.1;
        } else {
            tie += q;
            ev += q * (gain - mine);
        }
    }
    return { ev, win, lose, tie };
}

// ---- 手の評価 ----

// 見える盤：マス → { seat, id, type }（相手の type は null）
function cellsOf(view) {
    const cells = Array(CELLS).fill(null);
    view.pieces.forEach(p => { if (p.alive) cells[p.sq] = { seat: p.seat, id: p.id, type: p.type }; });
    return cells;
}

// 相手の駒が、マス sq に攻め込める確率の見積もりを作る。cells は動かしたあとの盤
function threatReach(cells, enemySeat, probs) {
    const list = [];
    cells.forEach((cell, sq) => {
        if (!cell || cell.seat !== enemySeat) return;
        const p = probs.get(cell.id);
        const reach = {};
        KINDS.forEach(k => {
            const mass = KIND_TYPES[k].reduce((s, i) => s + p[i], 0);
            if (mass > 0.0005) reach[k] = reachFrom(cells, sq, enemySeat, KIND_REP[k]);
        });
        list.push({ id: cell.id, p, reach });
    });
    return list;
}

// 駒 type がマス sq にいるとき、相手に取られる損の見積もり
function danger(threats, sq, type) {
    const mine = VALUE[type];
    let sum = 0;
    threats.forEach(({ p, reach }) => {
        KINDS.forEach(k => {
            if (!reach[k]?.includes(sq)) return;
            KIND_TYPES[k].forEach(i => {
                const q = p[i];
                if (q < 0.0005) return;
                const verdict = OUTCOME[TYPE_IDS[i]][INDEX[type]];
                if (verdict === 'attacker') sum += q * mine;
                else if (verdict === 'tie') sum += q * Math.max(0, mine - VALUE[TYPE_IDS[i]]) * 0.5;
            });
        });
    });
    return Math.min(mine, sum * TUNING.attackProb);
}

// 自分の軍旗に、相手の駒が次に攻め込める確率
function flagThreat(threats, flagSq) {
    if (flagSq < 0) return 0;
    let safe = 1;
    threats.forEach(({ p, reach }) => {
        let q = 0;
        KINDS.forEach(k => {
            if (reach[k]?.includes(flagSq)) q += KIND_TYPES[k].reduce((s, i) => s + p[i], 0);
        });
        safe *= 1 - Math.min(1, q);
    });
    return 1 - safe;
}

/**
 * 手の点（高いほどよい）。level は 'normal' か 'strong'（見積もりの精度の違い）
 */
function scoreMoves(view, level, rand) {
    const me = view.you;
    const probs = estimate(view, me, level);
    const cells = cellsOf(view);
    const mineAlive = view.pieces.filter(p => p.seat === me && p.alive);
    const flag = mineAlive.find(p => p.type === 'gunki');
    const flagSq = flag ? flag.sq : -1;
    const fwd = forwardOf(me);
    const enemySeat = 1 - me;
    const last = view.recent.findLast?.(m => m.seat === me) ?? [...view.recent].reverse().find(m => m.seat === me);
    const baseThreats = threatReach(cells, enemySeat, probs);

    const tune = LEVEL_TUNING[level];
    const out = view.moves.map(({ from, to }) => {
        const piece = cells[from];
        const type = piece.type;
        const target = cells[to];
        const after = [...cells];
        after[from] = null;
        let score = 0;
        const flagDef = TUNING.flagDefense * TUNING.flagAttackProb;
        if (target) {
            const o = attackOutcome(type, probs.get(target.id));
            score += o.ev;
            // 勝てる場合の盤（相手の駒を取り除いて、自分の駒が入る）と、負ける場合の盤（自分の駒が消える）で、軍旗と自分の駒の危なさを見る
            const winCells = [...after];
            winCells[to] = piece;
            const loseCells = [...after];
            const tieCells = [...after];
            tieCells[to] = null;
            const tw = threatReach(winCells, enemySeat, withoutProb(probs, target.id));
            const tl = threatReach(loseCells, enemySeat, probs);
            const tt = threatReach(tieCells, enemySeat, withoutProb(probs, target.id));
            const f = o.win * flagThreat(tw, flagSq) + o.lose * flagThreat(tl, flagSq) + o.tie * flagThreat(tt, flagSq);
            score -= f * flagDef;
            score -= o.win * danger(tw, to, type) * 0.9 * tune.safety;
        } else {
            after[to] = piece;
            const threats = threatReach(after, enemySeat, probs);
            score -= flagThreat(threats, flagSq) * flagDef;
            score += (danger(baseThreats, from, type) - danger(threats, to, type)) * tune.safety;
            // 動かした先から、次に攻め込める相手の駒の見込み
            let look = 0;
            reachFrom(after, to, me, type).forEach(t2 => {
                const c = after[t2];
                if (c && c.seat === enemySeat) look = Math.max(look, attackOutcome(type, probs.get(c.id)).ev);
            });
            score += look * tune.look;
        }
        const rows = (rowOf(to) - rowOf(from)) * fwd;
        score += rows * (rows > 0 ? TUNING.advance : -TUNING.back);
        if (last && last.id === piece.id && last.from === to) score -= 6; // 来た道をすぐ戻らない
        score += rand() * tune.noise;
        return { from, to, score };
    });
    return out;
}

// 相手の駒 id を除いた見積もり（取ったあとの盤で、その駒を数えない）
function withoutProb(probs, id) {
    const copy = new Map(probs);
    copy.delete(id);
    return copy;
}

// 手を選ぶ（level：'easy' | 'normal' | 'strong'）。戻り値：{ type: 'move', from, to } か null
export function chooseMove(view, level, rand = cpuRandom(view)) {
    if (!view.moves.length) return null;
    const lv = normalizeLevel(level);
    if (lv === 'easy' && rand() >= EASY_SENSIBLE) {
        const m = view.moves[Math.floor(rand() * view.moves.length)];
        return { type: 'move', from: m.from, to: m.to };
    }
    const scored = scoreMoves(view, lv === 'strong' ? 'strong' : 'normal', rand);
    let best = scored[0];
    scored.forEach(m => { if (m.score > best.score) best = m; });
    return { type: 'move', from: best.from, to: best.to };
}

// 席 seat の、CPU が出す配置。ゲームのシードと席から決めた乱数で作る（部屋の記録に残るので、再現には関わらない）
export function cpuLayout(game, seat) {
    const level = normalizeLevel(game.players[seat]?.cpuLevel ?? 'normal');
    const rand = createRandom(((game.options.seed ^ Math.imul(seat + 1, 0x9E3779B1)) >>> 0));
    return { type: 'setup', layout: makeLayout(rand, seat, level === 'easy' ? 'random' : 'solid') };
}

// CPU が今打つ操作（なければ null）
export function decide(game, seat) {
    if (!game.actors().includes(seat)) return null;
    if (game.phase === 'setup') return cpuLayout(game, seat);
    return chooseMove(createGameView(game, seat), game.players[seat].cpuLevel ?? 'normal');
}

// CPU に1手打たせる。打てたら true
export function runCpuStep(game, seat = cpuActor(game)) {
    if (seat === null || seat === undefined) return false;
    const command = decide(game, seat);
    if (command && game.applyCommand(seat, command)) return true;
    // 万一、選んだ手が通らなければ、いちばん単純な手を打つ
    const first = game.moves(seat)[0];
    return first ? game.applyCommand(seat, { type: 'move', from: first.from, to: first.to }) : false;
}

// ヒント：その席の、おすすめの操作（強さによらず「つよい」の考え方）。状態は変えない。打てなければ null
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    if (game.phase === 'setup') return cpuLayout(game, seat);
    return chooseMove(createGameView(game, seat), 'strong');
}
