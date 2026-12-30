/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 強さ
 * - やさしい：ほとんどでたらめ（出せる札を適当に出す・受ける）。1手ごとに15%だけ、ふつうで選ぶ
 * - ふつう：弱い札から使い切る。切り札は温存する（ほかに手がないときだけ使う）。安い攻めなら、切り札を使うより引き取る
 * - つよい：見えていない札（ほかの人の手札と山札）を何度も配り直し、打てる手ごとに、勝負が決まるまで打って、負けにくい手を選ぶ（search.js）。
 *   知られている札（引き取った札・めくった切り札）は、そのまま持たせる。山札がなくなって引き取りが続くときは、ときどき別の手を打つ
 * - ヒント：打ち比べをせず、見えている札から、相手が受けられる確率（超幾何分布）を数えて決める
 *
 * ふつうとヒントの決め方
 * 攻める：札の強さ（切り札は、ほかのどのスートよりも強い）が低い札から出す
 * 足す：切り札でない札を足す。ヒントは、切り札を、山札がなく、受けにくいときに足す
 * 守る：受けられる札のうち、いちばん弱い札で受ける。受けられなければ引き取る
 */

import { DECK, MAX_TABLE, rankOf, rankIndex, suitOf, power, beats } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { model: 'basic', noise: 0.1 },
    // search：試し打ちの回数の合計・最初に全部の手に使う割合・残す手の数・読みの中の打ち方（揺れ・安い攻めを切り札で受けずに引き取る割合・
    // 切り札を足し始める手札の枚数）・下のヒントと同じ決め方の手に足す点
    strong: { model: 'full', noise: 0, leadGroup: 2.5, search: { rollouts: 1000, first: 0.4, keepers: 3, noise: 1, take: 0.7, trumpAt: 2, prior: 0.02 } },
    hint: { model: 'full', noise: 0, leadGroup: 2.5 }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { random: true } // でたらめに出す（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今動かす CPU の席：手番（攻める・守る）の CPU
export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

function cpuRandom(game, seat, salt = 0) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + salt * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// ---- 札の値打ち ----

// 手札に持っておく値打ち（切り札は高い）
const keepValue = (card, trump) => (suitOf(card) === trump ? 3 + 0.5 * rankIndex(card) : 1 + 0.15 * rankIndex(card));
const isTrump = (card, view) => suitOf(card) === view.trump;

// ---- 見えている札から数える ----

// 自分には見えていない札（ほかの人の手札か、山札の中）
function unseenCards(view) {
    const seen = new Set([...view.hand, ...view.discard]);
    view.table.forEach(slot => { seen.add(slot.attack); if (slot.defense) seen.add(slot.defense); });
    view.known.forEach((list, seat) => { if (seat !== view.you) list.forEach(card => seen.add(card)); });
    if (view.trumpInStock) seen.add(view.trumpInStock);
    return DECK.filter(card => !seen.has(card));
}

// seat の手札のうち、どの札かわかっていない枚数
const hiddenCount = (view, seat) => Math.max(0, view.players[seat].count - view.known[seat].length);

// seat が、attack の札を受けられる確率（持っているとわかっている札で受けられれば 1）
export function coverProbability(view, seat, attack, unseen = unseenCards(view)) {
    if (view.known[seat].some(card => beats(card, attack, view.trump))) return 1;
    const n = hiddenCount(view, seat);
    const total = unseen.length;
    if (n <= 0 || total <= 0) return 0;
    const good = unseen.filter(card => beats(card, attack, view.trump)).length;
    if (good === 0) return 0;
    // 受けられる札が1枚も手札にない確率
    let none = 1;
    for (let i = 0; i < Math.min(n, total); i++) none *= Math.max(0, total - good - i) / (total - i);
    return 1 - none;
}

// ---- 受ける札の組み合わせ ----

// 場の受けていない札（slots は場の番号）を、手札で全部受けられる組み合わせ。弱い札を使う順に探す。なければ null
export function findCover(view, slots = uncoveredSlots(view)) {
    const order = [...slots].sort((a, b) => power(view.table[b].attack, view.trump) - power(view.table[a].attack, view.trump));
    const byPower = view.hand.map((card, i) => i).sort((a, b) => power(view.hand[a], view.trump) - power(view.hand[b], view.trump) || a - b);
    const used = new Set();
    const plan = [];
    const search = (k) => {
        if (k === order.length) return true;
        const slot = order[k];
        for (const i of byPower) {
            if (used.has(i) || !beats(view.hand[i], view.table[slot].attack, view.trump)) continue;
            used.add(i);
            plan.push({ slot, index: i });
            if (search(k + 1)) return true;
            plan.pop();
            used.delete(i);
        }
        return false;
    };
    return search(0) ? plan : null;
}

const uncoveredSlots = (view) => view.table.map((slot, i) => (slot.defense === null ? i : -1)).filter(i => i >= 0);
const tableRanks = (view) => new Set(view.table.flatMap(slot => [slot.attack, slot.defense]).filter(Boolean).map(rankOf));

// 攻める人が、いま足せる札の場所
function addableIndices(view) {
    if (view.table.length === 0 || view.table.length >= view.cap) return [];
    const ranks = tableRanks(view);
    return view.hand.map((card, i) => (ranks.has(rankOf(card)) ? i : -1)).filter(i => i >= 0);
}

// 次に守る人（受け流しの行き先）。手札のある席だけで数える
function nextDefender(view) {
    const count = view.players.length;
    for (let i = 1; i <= count; i++) {
        const seat = (view.defender + i) % count;
        if (view.players[seat].count > 0) return seat;
    }
    return null;
}

// 守る人が、受け流しできる札の場所（game.js の transferable と同じ条件）
function transferIndices(view) {
    if (view.transfer !== 'on' || view.table.length === 0 || view.table.some(slot => slot.defense !== null)) return [];
    if (view.players.filter(p => p.count > 0).length < 3) return [];
    const next = nextDefender(view);
    if (next === null || next === view.attacker) return [];
    if (view.table.length + 1 > view.players[next].count || view.table.length + 1 > MAX_TABLE) return [];
    const rank = rankOf(view.table[0].attack);
    return view.hand.map((card, i) => (rankOf(card) === rank ? i : -1)).filter(i => i >= 0);
}

// ---- 攻める・足す ----

function decideAttack(view, random, profile) {
    const lead = view.table.length === 0;
    const adds = lead ? view.hand.map((_, i) => i) : addableIndices(view);
    if (profile.random) {
        if (!lead && (adds.length === 0 || random() < 0.5)) return { type: 'done' };
        return { type: 'attack', indices: [pickOne(adds, random)] };
    }
    const sorted = [...adds].sort((a, b) => power(view.hand[a], view.trump) - power(view.hand[b], view.trump) || a - b);
    if (profile.model === 'basic') return decideAttackBasic(view, random, profile, lead, sorted);
    return decideAttackFull(view, lead, sorted, profile);
}

function decideAttackBasic(view, random, profile, lead, sorted) {
    const hand = view.hand;
    if (lead) {
        // いちばん弱い札の数字。同じ数字の切り札でない札は、半分の確率でまとめて出す
        const first = sorted[0];
        const rank = rankOf(hand[first]);
        const same = sorted.filter(i => rankOf(hand[i]) === rank && !isTrump(hand[i], view));
        const group = same.length >= 2 && random() < 0.5 ? same.slice(0, view.cap) : [first];
        return { type: 'attack', indices: group.sort((a, b) => a - b) };
    }
    // 足す：切り札でない、10以下の札だけ
    const cheap = sorted.filter(i => !isTrump(hand[i], view) && rankIndex(hand[i]) <= 4);
    const invert = random() < profile.noise;
    if (cheap.length === 0 || invert) return { type: 'done' };
    return { type: 'attack', indices: [cheap[0]] };
}

// 攻める：弱い札から出し、同じ数字は、まとめて出したほうが得なら（札を減らせる）まとめる。受けにくそうな札を選ぶ案は、
// cpu-match で負けが増えたので採らない（高い札を使ってしまう）。足す札は、切り札を温存し、山札がなくなってから相手の手札の確からしさで決める
function decideAttackFull(view, lead, sorted, profile) {
    const hand = view.hand;
    const defender = view.defender;
    const unseen = unseenCards(view);
    const endgame = view.stockCount === 0;
    if (lead) {
        // 同じ数字をまとめて出す案と、1枚だけ出す案を、数字ごとに比べる
        const groups = new Map();
        sorted.forEach(i => {
            const rank = rankOf(hand[i]);
            if (!groups.has(rank)) groups.set(rank, []);
            groups.get(rank).push(i);
        });
        let best = null;
        groups.forEach(indices => {
            const plain = indices.filter(i => !isTrump(hand[i], view));
            const options = [[indices[0]]];
            if (plain.length >= 2) options.push(plain.slice(0, Math.min(view.cap, 3)));
            options.forEach(set => {
                const cards = set.map(i => hand[i]);
                const cost = cards.reduce((s, c) => s + power(c, view.trump), 0);
                const score = cost - profile.leadGroup * set.length;
                if (best === null || score < best.score) best = { score, set };
            });
        });
        return { type: 'attack', indices: [...best.set].sort((a, b) => a - b) };
    }
    // 足す：切り札でない札は足す（相手の手札を減らさせ、自分の札を減らせる）。切り札は、山札がなく、受けにくいか、足して上がれるときだけ
    let pick = null;
    sorted.forEach(i => {
        const card = hand[i];
        const p = coverProbability(view, defender, card, unseen);
        const trump = isTrump(card, view);
        const finish = hand.length === 1;
        const ok = trump ? endgame && (finish || p < 0.3) : true;
        if (ok && (pick === null || p < pick.p - 1e-9)) pick = { i, p };
    });
    return pick ? { type: 'attack', indices: [pick.i] } : { type: 'done' };
}

// ---- 守る ----

function decideDefense(view, random, profile) {
    const hand = view.hand;
    const slots = uncoveredSlots(view);
    const transfers = transferIndices(view);
    const started = view.table.some(slot => slot.defense !== null);
    if (profile.random) {
        const options = [];
        slots.forEach(slot => hand.forEach((card, index) => { if (beats(card, view.table[slot].attack, view.trump)) options.push({ type: 'defend', slot, index }); }));
        transfers.forEach(index => options.push({ type: 'transfer', index }));
        if (options.length === 0 || (!started && random() < 0.2)) return { type: 'take' };
        return pickOne(options, random);
    }
    const plan = findCover(view, slots);
    const cover = plan ? { type: 'defend', slot: plan[0].slot, index: plan[0].index } : null;
    const cheapest = (indices) => [...indices].sort((a, b) => power(hand[a], view.trump) - power(hand[b], view.trump) || a - b)[0];
    // 受け流し：切り札でない札で
    const plainTransfers = transfers.filter(i => !isTrump(hand[i], view));

    if (profile.model === 'basic') {
        if (!started && plainTransfers.length > 0 && random() < 0.5) return { type: 'transfer', index: cheapest(plainTransfers) };
        if (!plan) return { type: 'take' };
        // 切り札を使わないと受けられない安い攻めは、山札があるうちは引き取ることが多い
        const needTrump = plan.some(step => isTrump(hand[step.index], view));
        const cheapAttack = slots.every(slot => !isTrump(view.table[slot].attack, view) && rankIndex(view.table[slot].attack) <= 4);
        if (!started && needTrump && cheapAttack && view.stockCount > 0 && random() > profile.noise) return { type: 'take' };
        return cover;
    }

    // つよい
    const coverCost = plan ? plan.reduce((s, step) => s + keepValue(hand[step.index], view.trump), 0) : Infinity;
    if (!started && plainTransfers.length > 0) {
        const index = cheapest(plainTransfers);
        const next = nextDefender(view);
        const unseen = unseenCards(view);
        const nextCover = view.table.reduce((p, slot) => p * coverProbability(view, next, slot.attack, unseen), 1);
        const gain = (1 - nextCover) * 4 + (plan ? coverCost * 0.5 : 6);
        if (gain > keepValue(hand[index], view.trump) + 0.5) return { type: 'transfer', index };
    }
    if (!plan) return { type: 'take' };
    // 受けられるなら受ける（引き取るより得なことが多いと、cpu-match で確かめた）
    return cover;
}

// ---- 手を決める ----

// その席が今打てる手（{ type, … }）。なければ null
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    const resolved = resolve(profile, random);
    const view = viewOf(game, seat);
    const command = game.phase === 'attack' ? decideAttack(view, random, resolved) : decideDefense(view, random, resolved);
    if (!resolved.search) return command;
    const best = searchCommand(view, command, random, resolved.search);
    return game.takeStreak >= STALL_TAKES && random() < 0.5 ? otherCommand(view, best, random) : best;
}

// 引き取りがこの回数続いたら、同じ形の繰り返しとみなす
export const STALL_TAKES = 10;

// best ではない手を1つ選ぶ（ほかになければ best）。試し打ちは毎回同じ手を選びやすく、相手も同じ打ち方だと終わらないので、輪から抜ける
function otherCommand(view, best, random) {
    const others = candidateCommands(view).filter(c => !sameCommand(c, best));
    if (others.length === 0) return best;
    const { cards, card, ...command } = pickOne(others, random);
    return command;
}

// 打てる手を並べる。手札の場所と、札の名前の両方を持つ
function candidateCommands(view) {
    const hand = view.hand;
    const list = [];
    if (view.phase === 'attack') {
        const lead = view.table.length === 0;
        const adds = lead ? hand.map((_, i) => i) : addableIndices(view);
        if (!lead) list.push({ type: 'done' });
        for (const i of adds) list.push({ type: 'attack', indices: [i], cards: [hand[i]] });
        if (lead) {
            // 同じ数字をまとめて出す手
            const ranks = new Set(hand.map(rankOf));
            for (const r of ranks) {
                const same = hand.map((card, i) => i).filter(i => rankOf(hand[i]) === r && !isTrump(hand[i], view)).slice(0, view.cap);
                for (let n = 2; n <= same.length; n++) list.push({ type: 'attack', indices: same.slice(0, n), cards: same.slice(0, n).map(i => hand[i]) });
            }
        }
        return list;
    }
    list.push({ type: 'take' });
    for (const index of transferIndices(view)) list.push({ type: 'transfer', index, card: hand[index] });
    // まだ受けていない札ごとに、受けられる札を並べる
    for (const slot of uncoveredSlots(view)) {
        hand.forEach((card, index) => {
            if (beats(card, view.table[slot].attack, view.trump)) list.push({ type: 'defend', slot, index, card });
        });
    }
    return list;
}

const sameCommand = (a, b) => a.type === b.type && a.index === b.index && a.slot === b.slot && String(a.indices) === String(b.indices);

// 配り直しの試し打ちで選ぶ。base（試し打ちをしない決め方の手）には、少し点を足す
function searchCommand(view, base, random, search) {
    const list = candidateCommands(view);
    if (!list.some(c => sameCommand(c, base))) {
        const cards = base.indices?.map(i => view.hand[i]);
        list.push({ ...base, cards, card: base.index === undefined ? undefined : view.hand[base.index] });
    }
    if (list.length === 1) return base;
    const at = choose(view, list, list.map(c => (sameCommand(c, base) ? search.prior : 0)), random, search);
    const { cards, card, ...command } = list[at];
    return command;
}

// 1手進める。進んだら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = chooseCpuCommand(game, seat, profile);
    if (!command) return false;
    if (game.applyCommand(seat, command)) return true;
    // 決めた手が通らなかったときも止まらないように、必ず通る手にする
    return game.applyCommand(seat, fallbackCommand(game, seat));
}

function fallbackCommand(game, seat) {
    if (game.phase === 'defend') return { type: 'take' };
    if (game.table.length > 0) return { type: 'done' };
    const hand = game.players[seat].hand;
    let low = 0;
    hand.forEach((card, i) => { if (power(card, game.trump) < power(hand[low], game.trump)) low = i; });
    return { type: 'attack', indices: [low] };
}

// ヒント（おすすめの手）：試し打ちをしない決め方（選んだ強さに左右されない）
export function suggest(game, seat) {
    if (game.isOver() || !game.players[seat]) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
