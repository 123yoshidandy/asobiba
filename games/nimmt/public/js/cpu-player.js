/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や、公開前に選んだカードはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 方針：手札の各カードについて、そのカードで列を引き取ってしまう危なさ（失点の見込み）を見積もり、いちばん安全なカードを出す
 * - normal（画面の CPU）は、見積もりが大ざっぱで、揺れがあり、ときどき2番目の手を選ぶ（強すぎないように）
 * - easy（やさしい）は、1手ごとに85% は出せるカード・引き取る列からでたらめに選び、残りの15% だけ normal と同じ判断をする
 * - 「選んで取る」では、中くらいの数の札を取る（ふつうは揺れが大きく、つよいは数の固まりも避ける）
 * - strong（つよい）は、まだ見えていないカードから相手の手札を何度も仮に配り、ラウンドの終わりまで打ってみて、
 *   自分の失点がいちばん少なく、ほかの人の失点が多くなる札を選ぶ
 *   ほかの人の打ち方は、出し終わったラウンドの出し方から席ごとに見立てる（readStyles。はじめは、ほとんどが「安全な札を出す」）。
 *   仮に配るときは、小さい札から出していそうな人には直前に出した札より大きい札を、大きい札からの人には小さい札を先に配る
 */

import Game, { CARD_COUNT, ROW_LIMIT, bullsOf, sumBulls, targetRow } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { counting: false, noise: 0.4, secondBest: 0.25, randomRate: 0.85 },
    normal: { counting: false, noise: 0.4, secondBest: 0.25 },
    strong: { counting: true, noise: 0.05, secondBest: 0, budget: 60000 }, // budget は、札を選ぶときの読みの回数のめやす
    random: { random: true } // でたらめに出す（強さを測る比較用）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や遊びかけを読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    // 見えていないカードを数えないなら、イベントは要らない（写すと遅い）
    const view = createGameView(game, seat, { since: game.logTotal, events: !!profile.budget });
    const random = cpuRandom(game, seat);
    if (profile.random || (profile.randomRate && random() < profile.randomRate)) {
        if (view.phase === 'chooseRow') return { type: 'takeRow', row: Math.floor(random() * view.rows.length) };
        if (view.phase === 'draft') return { type: 'pick', card: view.packet[Math.floor(random() * view.packet.length)] };
        return { type: 'play', card: view.hand[Math.floor(random() * view.hand.length)] };
    }
    if (view.phase === 'chooseRow') return { type: 'takeRow', row: chooseRow(view.rows) };
    if (view.phase === 'draft') return { type: 'pick', card: chooseDraft(view, random, profile) };
    return { type: 'play', card: profile.budget ? searchCard(game, view, random, profile) : chooseCard(view, random, profile) };
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.phase === 'draft') return game.packets[seat].some(card => game.applyCommand(seat, { type: 'pick', card }));
    if (game.phase === 'chooseRow') return [0, 1, 2, 3].some(row => game.applyCommand(seat, { type: 'takeRow', row }));
    return game.players[seat].hand.some(card => game.applyCommand(seat, { type: 'play', card }));
}

// CPU を1回ぶん進める。「選んで取る」は、まだ選んでいない CPU をまとめて進める（間を置くのは、札を回すたびに1回）
export function runCpuTurn(game, profile) {
    const seats = cpuActors(game);
    const now = game.phase === 'draft' ? seats : seats.slice(0, 1);
    return now.map(seat => runCpuStep(game, seat, profile)).some(Boolean);
}

// ---- 判断 ----

// 引き取る列：牛のいちばん少ない列。同じなら短い列
export function chooseRow(rows) {
    let best = 0;
    let bestCost = Infinity;
    rows.forEach((row, index) => {
        const cost = sumBulls(row) + row.length * 0.01;
        if (cost < bestCost) {
            best = index;
            bestCost = cost;
        }
    });
    return best;
}

// まだ見えていないカード（自分の手札・列・このラウンドで公開されたカード以外）
function unseenCards(view) {
    const seen = new Set([...view.hand, ...view.rows.flat()]);
    // このラウンドで公開されたカード（最後の配りより後の reveal）
    const lastDeal = view.events.findLastIndex(e => e.type === 'deal');
    view.events.slice(lastDeal + 1).filter(e => e.type === 'reveal').forEach(e => e.plays.forEach(p => seen.add(p.card)));
    const unseen = [];
    for (let c = 1; c <= CARD_COUNT; c++) if (!seen.has(c)) unseen.push(c);
    return unseen;
}

// カードを出したときの失点の見込み
function estimateCost(view, card) {
    const rows = view.rows;
    const row = targetRow(rows, card);
    const others = view.players.length - 1;
    if (row < 0) {
        // どの列にも置けない：いちばん牛の少ない列を引き取る
        return Math.min(...rows.map(sumBulls)) + 0.5;
    }
    const last = rows[row].at(-1);
    const length = rows[row].length;
    const bulls = sumBulls(rows[row]);
    const gap = card - last;
    // 割り込みで列が伸びたときの牛（平均1.5頭）も見込む
    const grown = (k) => bulls + k * 1.5;
    // 大ざっぱな見積もり：列が長いほど、差が大きいほど危ない
    const danger = length >= 5 ? 0.85
        : length === 4 ? Math.min(0.6, gap / 20 * others / 3)
            : length === 3 ? Math.min(0.3, gap / 50 * others / 3)
                : 0.02;
    return danger * grown(ROW_LIMIT - length);
}

// ---- 仮に配って、ラウンドの終わりまで打ってみる ----

// 列は、末尾の数・枚数・牛の数だけ持つ
const summarize = (rows) => rows.map(row => ({ last: row.at(-1), length: row.length, bulls: sumBulls(row) }));
const HAND_SIZE = 10;
const cheapest = (rows) => rows.reduce((best, row, i) => (row.bulls * 100 + row.length < rows[best].bulls * 100 + rows[best].length ? i : best), 0);
const rowOf = (rows, card) => {
    let best = -1;
    for (let i = 0; i < rows.length; i++) if (rows[i].last < card && (best < 0 || rows[i].last > rows[best].last)) best = i;
    return best;
};

// 札を置いて、引き取った牛の数を返す
function place(rows, card) {
    let index = rowOf(rows, card);
    const row = rows[index < 0 ? (index = cheapest(rows)) : index];
    const takes = card < row.last || row.length >= ROW_LIMIT;
    const taken = takes ? row.bulls : 0;
    row.bulls = (takes ? 0 : row.bulls) + bullsOf(card);
    row.length = takes ? 1 : row.length + 1;
    row.last = card;
    return taken;
}

// 読みの中の打ち方：列の長さと末尾との差だけで、いちばん安全な札を出す
function quickPick(rows, hand, players) {
    let best = 0;
    let bestCost = Infinity;
    for (let i = 0; i < hand.length; i++) {
        const card = hand[i];
        const index = rowOf(rows, card);
        let cost;
        if (index < 0) cost = rows[cheapest(rows)].bulls + 0.5;
        else {
            const { last, length, bulls } = rows[index];
            const gap = card - last;
            const danger = length >= 5 ? 0.85 : length === 4 ? Math.min(0.6, gap / 20 * (players - 1) / 3)
                : length === 3 ? Math.min(0.3, gap / 50 * (players - 1) / 3) : 0.02;
            cost = danger * (bulls + (ROW_LIMIT - length) * 1.5);
        }
        cost -= bullsOf(card) * 0.02 + card * 0.0005;
        if (cost < bestCost) {
            best = i;
            bestCost = cost;
        }
    }
    return best;
}

// ---- ほかの人の打ち方の見立て ----

// usual は上の quickPick（安全な札を出す）。weight：何も見ていないうちの割合
export const STYLES = [
    { name: 'usual', weight: 0.82 },
    { name: 'low', weight: 0.06 },  // 小さい札から
    { name: 'high', weight: 0.06 }, // 大きい札から
    { name: 'near', weight: 0.06 }  // 列の末尾に近い札から
];

// 打ち方 style の人が hand から出す札の位置
function stylePick(style, rows, hand, players, random) {
    if (style === 'usual') return quickPick(rows, hand, players);
    if (random && style !== 'near' && hand.length > 1 && random() < 0.25) {
        const order = hand.map((card, i) => i).sort((a, b) => (style === 'high' ? hand[b] - hand[a] : hand[a] - hand[b]));
        return order[1];
    }
    let best = 0;
    let bestValue = Infinity;
    for (let i = 0; i < hand.length; i++) {
        let value = style === 'high' ? -hand[i] : hand[i];
        if (style === 'near') {
            const index = rowOf(rows, hand[i]);
            value = index < 0 || rows[index].length >= ROW_LIMIT ? 1000 + hand[i] : hand[i] - rows[index].last;
        }
        if (value < bestValue) {
            best = i;
            bestValue = value;
        }
    }
    return best;
}

// この対局の操作の記録をたどり、出し終わったラウンド（手札の中身がすべて公開された分）から、席ごとの打ち方の割合を出す
export function readStyles(record) {
    const game = new Game(record.players, record.options);
    const count = game.players.length;
    const weights = game.players.map(() => STYLES.map(style => style.weight));
    let tricks = [];
    let plays = [];
    let rows = null;
    for (const { playerId, command } of record.commands) {
        if (command.type === 'play') {
            if (!plays.length) rows = summarize(game.rows);
            plays[playerId] = command.card;
        }
        if (!game.applyCommand(playerId, command)) break;
        if (command.type !== 'play' || Object.keys(plays).length < count) continue;
        tricks.push({ rows, plays });
        plays = [];
        if (tricks.length < HAND_SIZE) continue;
        for (let seat = 0; seat < count; seat++) {
            const hand = tricks.map(t => t.plays[seat]);
            for (let n = 0; n < HAND_SIZE - 1; n++) {
                const held = hand.slice(n).sort((a, b) => a - b);
                const next = STYLES.map((style, i) => {
                    if (style.name === 'low' || style.name === 'high') {
                        const rank = style.name === 'low' ? held.indexOf(hand[n]) : held.length - 1 - held.indexOf(hand[n]);
                        const near = held.length > 2 ? [0.65, 0.25, 0.1 / (held.length - 2)] : [0.75, 0.25, 0];
                        return weights[seat][i] * near[Math.min(rank, 2)];
                    }
                    const fit = held[stylePick(style.name, tricks[n].rows, held, count)] === hand[n];
                    const sure = style.name === 'usual' ? 0.45 : 0.85;
                    return weights[seat][i] * (fit ? sure : (1 - sure) / (held.length - 1));
                });
                const total = next.reduce((a, b) => a + b, 0);
                weights[seat] = next.map(w => w / total);
            }
        }
        tricks = [];
    }
    // このラウンドで、席ごとに直前に出した札
    const last = tricks.length ? tricks.at(-1).plays : [];
    return { weights, last };
}

function sampleStyle(weights, random) {
    let left = random();
    const i = weights.findIndex(w => (left -= w) < 0);
    return STYLES[i < 0 ? 0 : i].name;
}

// 見えていない札を相手に配る。小さい札から出す人には、直前に出した札より大きい札を（大きい札からの人には小さい札を）先に配る
function dealByStyle(unseen, size, styles, last, random) {
    const pool = [...unseen];
    for (let i = 0; i < pool.length; i++) {
        const j = i + Math.floor(random() * (pool.length - i));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const taken = new Set();
    const hands = styles.map(() => []);
    const give = (k, fits) => {
        for (const card of pool) {
            if (hands[k].length >= size) return;
            if (!taken.has(card) && fits(card)) {
                taken.add(card);
                hands[k].push(card);
            }
        }
    };
    styles.forEach((style, k) => {
        if (last[k] && style === 'low') give(k, card => card > last[k]);
        if (last[k] && style === 'high') give(k, card => card < last[k]);
    });
    styles.forEach((style, k) => give(k, () => true));
    return hands;
}

// 候補の札ごとに、（自分の失点 − ほかの人の失点の平均）の合計を出して、いちばん小さい札を選ぶ
// 相手の手札はのぞかず、見えていない札から配り直す。どの候補も同じ配り方で比べる
function searchCard(game, view, random, profile) {
    const unseen = unseenCards(view);
    const count = view.players.length;
    const size = view.hand.length;
    if (size === 1) return view.hand[0];
    const samples = Math.ceil(profile.budget / (size * size * count));
    const totals = view.hand.map(() => 0);
    const base = summarize(view.rows);
    const { weights, last } = readStyles(game.persist());
    for (let n = 0; n < samples; n++) {
        // 相手の打ち方は、回ごとに、見立ての割合で決める（どの候補も同じ）
        const others = weights.map((w, id) => id).filter(id => id !== view.you);
        const styles = [null, ...others.map(id => sampleStyle(weights[id], random))];
        const dealt = dealByStyle(unseen, size, styles.slice(1), others.map(id => last[id]), random);
        view.hand.forEach((first, candidate) => {
            const rows = base.map(row => ({ ...row }));
            const hands = [[...view.hand], ...dealt.map(hand => [...hand])];
            for (let trick = 0; trick < size; trick++) {
                const plays = hands.map((hand, seat) => {
                    const at = trick === 0 && seat === 0 ? candidate : seat === 0 ? quickPick(rows, hand, count) : stylePick(styles[seat], rows, hand, count, random);
                    return { seat, card: hand.splice(at, 1)[0] };
                }).sort((a, b) => a.card - b.card);
                for (const { seat, card } of plays) {
                    const taken = place(rows, card);
                    totals[candidate] += seat === 0 ? taken : -taken / (count - 1);
                }
            }
        });
    }
    let best = 0;
    view.hand.forEach((card, i) => { if (totals[i] - bullsOf(card) * 1e-6 < totals[best] - bullsOf(view.hand[best]) * 1e-6) best = i; });
    return view.hand[best];
}

function chooseCard(view, random, profile) {
    const scored = view.hand.map(card => {
        let cost = estimateCost(view, card);
        // 安全なら、牛の多いカードや大きいカードを先に手放しておく（終盤に詰まらないように）
        cost -= bullsOf(card) * 0.02 + card * 0.0005;
        cost *= 1 + (random() * 2 - 1) * profile.noise;
        cost += random() * 0.05;
        return { card, cost };
    }).sort((a, b) => a.cost - b.cost);
    if (scored.length > 1 && random() < profile.secondBest) return scored[1].card;
    return scored[0].card;
}

// 「選んで取る」でどれを取るか。値が小さい札ほど取りたい（案を自動対局で比べて決めた）
// 列の末尾は大きいほうへ伸びるので、大きすぎる札も小さすぎる札も引き取りやすい。中くらいの数を取る。
// つよいは、手元の札と数が固まらないようにもする
function draftCost(view, card, profile) {
    const near = profile.counting ? Math.min(6, ...view.hand.map(have => Math.abs(have - card))) : 0;
    return Math.abs(card - CARD_COUNT / 2) - near * 2;
}

function chooseDraft(view, random, profile) {
    const scored = view.packet.map(card => ({ card, cost: draftCost(view, card, profile) + random() * (profile.counting ? 1 : 30) }))
        .sort((a, b) => a.cost - b.cost);
    if (scored.length > 1 && random() < profile.secondBest) return scored[1].card;
    return scored[0].card;
}

// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(game.actors().includes(seat))) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
