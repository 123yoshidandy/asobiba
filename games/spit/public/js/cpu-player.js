/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の列の下の札や山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 出す手の選び方（出せる手は、列と場の山の組）
 * - つよい：この番に出す順番（と、どこで止めるか）を全部読んで、出し終えたあとの形を点数で比べる（WEIGHTS）。
 *   出した枚数が多いほどよい。札の多い列から出すほどよい（次の札が表になって、選べる手が増える）。
 *   相手が次の番に続けて出せる枚数（相手の列の一番上は見えている）が少ないほどよい。自分が次の番に出せる見込みが高いほどよい
 *   （列の次の札は見えないので、読めない）。列を出し切れる手は必ず選ぶ
 * - ふつう：出せる手からでたらめに選び、出せる限り出す（途中で止めない）
 * - やさしい：札の少ない列から出し、1枚出したら止めることが多い（残りはほとんどでたらめ。ふつうの決め方は 5%）
 *
 * ヒントは、つよいの決め方で選ぶ（選んだ強さに左右されない）
 */

import { adjacent } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.05, poor: 0.65 }, // 5% はふつう、65% は札の少ない列から出してすぐ止める、残りはでたらめ
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「ふつう」「へたな手」「でたらめ」のどれかを引く
function resolve(profile, random) {
    if (profile.sensible === undefined) return profile;
    const r = random();
    if (r < profile.sensible) return PROFILES.normal;
    return r < profile.sensible + profile.poor ? { kind: 'poor', poor: true } : PROFILES.random;
}

// 今動かす CPU の席
export function cpuActors(game) {
    if (game.isOver() || game.turn === null) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];

// つよいの点数の重み（cpu-match で比べて決めた）
export const WEIGHTS = { play: 1, deny: 1.1, next: 0.3, unknown: 0.25, tall: 0.5 };

// 列の一番上の札 tops（null は空か、次の札が見えない列）と場の山の一番上 piles から、続けて出せる最大の枚数
// 出した列の次の札は見えないので、その先は数えない（1列から出せるのは1枚まで）
export function maxChain(tops, piles) {
    const memo = new Map();
    const walk = (used, a, b) => {
        const key = `${used}|${a}|${b}`;
        if (memo.has(key)) return memo.get(key);
        let best = 0;
        tops.forEach((card, col) => {
            if (card === null || used & (1 << col)) return;
            const next = used | (1 << col);
            if (adjacent(card, a)) best = Math.max(best, 1 + walk(next, card, b));
            if (adjacent(card, b)) best = Math.max(best, 1 + walk(next, a, card));
        });
        memo.set(key, best);
        return best;
    };
    return walk(0, piles[0], piles[1]);
}

// 次の1手を、これから出す順番を全部読んで決める（見えない札は読まない）
// 出し終えたときの点数：出した枚数 − 相手が次の番に続けて出せる枚数 + 自分が次の番に出せる見込み
function planStrong(view, legal) {
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    const oppTops = opp.cols.map(c => c.top);
    const canStop = view.played > 0;
    const memo = new Map();
    // 戻り値：{ value, move }（move が null なら、ここで止める）
    const search = (tops, hidden, piles, len, gain, counts) => {
        const key = `${tops.join()}|${piles.join()}|${len}|${gain}`;
        if (memo.has(key)) return memo.get(key);
        let best = null;
        if (canStop || len > 0) {
            const theirs = maxChain(oppTops, piles);
            const mine = maxChain(tops, piles) + hidden * WEIGHTS.unknown;
            best = { value: gain - WEIGHTS.deny * theirs + WEIGHTS.next * mine, move: null };
        }
        tops.forEach((card, col) => {
            if (card === null) return;
            [0, 1].forEach(pile => {
                if (!adjacent(card, piles[pile])) return;
                const nextTops = [...tops];
                nextTops[col] = null;
                const nextPiles = [...piles];
                nextPiles[pile] = card;
                const more = counts[col] > 1 ? 1 : 0;
                // 札の多い列から出すと、次の札が表になって選べる手が増える
                const nextGain = gain + WEIGHTS.play + WEIGHTS.tall * (2 * counts[col] - 1);
                const nextCounts = [...counts];
                nextCounts[col]--;
                const done = nextCounts.every(n => n === 0);
                const sub = done ? { value: 1e6 } : search(nextTops, hidden + more, nextPiles, len + 1, nextGain, nextCounts);
                if (!best || sub.value > best.value) best = { value: sub.value, move: { col, pile } };
            });
        });
        memo.set(key, best);
        return best;
    };
    // 列を出し切る手は、必ず選ぶ
    const winning = legal.find(move => me.cols.every((c, i) => c.count === 0 || (i === move.col && c.count === 1)));
    if (winning) return { move: winning };
    const tops = me.cols.map(c => c.top);
    const first = search(tops, 0, view.centers.map(c => c.top), 0, 0, me.cols.map(c => c.count));
    return first;
}

function decideStrong(view, legal, random) {
    const plan = planStrong(view, legal);
    if (!plan.move) return { type: 'endTurn' };
    return { type: 'play', col: plan.move.col, pile: plan.move.pile };
}

// ふつう：出せる手から選び、出せる限り出す（止めない）
function decideNormal(view, legal, random) {
    const move = pick(legal, random);
    return { type: 'play', col: move.col, pile: move.pile };
}

function decideRandom(view, legal, random) {
    // 1枚以上出したあとは、たまに止める
    if (view.played > 0 && random() < 0.35) return { type: 'endTurn' };
    const move = pick(legal, random);
    return { type: 'play', col: move.col, pile: move.pile };
}

// やさしいのへたな手：1枚出したら止める。出す列は、札のいちばん少ない列（次の札が表にならない）
function decidePoor(view, legal) {
    if (view.played > 0) return { type: 'endTurn' };
    const count = (move) => view.players[view.you].cols[move.col].count;
    const move = legal.reduce((best, m) => (count(m) < count(best) ? m : best));
    return { type: 'play', col: move.col, pile: move.pile };
}

// ビューだけから、手番の席の次の1手を決める
export function decide(view, random, profile = PROFILES.normal) {
    const legal = view.playable;
    if (legal.length === 0) return { type: view.played > 0 ? 'endTurn' : 'pass' };
    const chosen = resolve(profile, random);
    if (chosen.kind === 'strong') return decideStrong(view, legal, random);
    if (chosen.kind === 'poor') return decidePoor(view, legal);
    if (chosen.kind === 'normal') return decideNormal(view, legal, random);
    return decideRandom(view, legal, random);
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。手番でなければ何もしない
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、必ず通る手を打つ
    const move = game.playable(seat)[0];
    if (move) return game.applyCommand(seat, { type: 'play', ...move });
    return game.applyCommand(seat, { type: 'pass' }) || game.applyCommand(seat, { type: 'endTurn' });
}

// ヒント：自分の番に、CPU（つよいの決め方）が選ぶ手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

