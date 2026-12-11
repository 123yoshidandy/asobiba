/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（伏せた札・山札の中身・ほかの人が引いた札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 決める場面は3つ：最初に表にする札（reveal）／山札を引くか捨て札を取るか（draw・take）／手に入れた札の置き場所（swap・discard）
 *
 * - つよい：見えていない札（見えている札と捨て札を引いた残り）の数字の分布から、6枚の点の期待値を求めて比べる。
 *   伏せた札は、その分布の平均として数える。列がそろう見込みも、期待値に入れる。
 *   山札を引くときは、引ける札ごとに「いちばんよい置き方」を求めて平均する（取る手と比べる）。
 *   捨てる札は、次の人が使うと得をするかを、次の人の見えている札で見積もって減点する（捨て札を読む）。
 *   伏せた札をめくる手には、情報の分だけ少し加点する。自分の最後の1手（相手が6枚を表にしたあと）には、その加点をしない
 * - ふつう：札の点で決める。低い札（K・A・2・3）は取って入れ替え、同じ数字の札がある列のもう一方に置いて列をそろえる。
 *   高い札と入れ替えられるときも入れ替える。あとは、捨てて伏せた札をめくる（同じ列の相手が表の札を優先）
 * - やさしい：ほとんどでたらめ（15% だけ、ふつうの決め方）
 *
 * ヒントは、つよいの決め方で選ぶ（選んだ強さに左右されない）
 */

import { RANKS, DECK, GRID_SIZE, COLUMNS, rankOf, pointsOf, partnerOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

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

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logs.length, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];
const downs = (grid) => grid.map((card, pos) => (card ? -1 : pos)).filter(pos => pos >= 0);
const ups = (grid) => grid.map((card, pos) => (card ? pos : -1)).filter(pos => pos >= 0);
const RANK_POINTS = Object.fromEntries(RANKS.map(rank => [rank, pointsOf(rank + 'S')]));
const AVERAGE_DOWN = 6.5; // 伏せた札の点の見当（K・A・2 を含めた平均はもっと低いが、見えない札は悪く見ておく）

// ---- つよいの見積もり ----

// 見えていない札の数字の分布から、6枚の点の期待値を求める道具
export function buildModel(view) {
    const known = new Set();
    view.players.forEach(p => p.grid.forEach(card => card && known.add(card)));
    view.discards.forEach(card => known.add(card));
    if (view.held) known.add(view.held);
    if (view.holding?.card) known.add(view.holding.card);
    const counts = Object.fromEntries(RANKS.map(rank => [rank, 0]));
    DECK.forEach(card => { if (!known.has(card)) counts[rankOf(card)]++; });
    const total = RANKS.reduce((sum, rank) => sum + counts[rank], 0);

    // 同じ列で、片方が数字 rank で見えていて、もう片方が伏せているときの期待値
    const single = Object.fromEntries(RANKS.map(rank => [rank, total === 0 ? RANK_POINTS[rank] + AVERAGE_DOWN : RANKS.reduce(
        (sum, other) => sum + counts[other] / total * (other === rank ? 0 : RANK_POINTS[rank] + RANK_POINTS[other]), 0)]));
    // 同じ列の両方が伏せているときの期待値
    let pair = 2 * AVERAGE_DOWN;
    if (total >= 2) {
        pair = 0;
        for (const a of RANKS) {
            for (const b of RANKS) {
                const ways = a === b ? counts[a] * (counts[a] - 1) : counts[a] * counts[b];
                if (a !== b) pair += ways / (total * (total - 1)) * (RANK_POINTS[a] + RANK_POINTS[b]);
            }
        }
    }

    const column = (top, bottom) => {
        if (top && bottom) return rankOf(top) === rankOf(bottom) ? 0 : RANK_POINTS[rankOf(top)] + RANK_POINTS[rankOf(bottom)];
        if (top || bottom) return single[rankOf(top ?? bottom)];
        return pair;
    };
    // 6枚（伏せた札は null）の、最後に数える点の期待値
    const ev = (grid) => {
        let sum = 0;
        for (let c = 0; c < COLUMNS; c++) sum += column(grid[c], grid[c + COLUMNS]);
        return sum;
    };
    return { counts, total, ev, column };
}

const with1 = (grid, pos, card) => grid.map((value, i) => (i === pos ? card : value));

// 次の人が、捨てた札を取ると、どれだけ得をするか（期待値の減り）。次の人が使いそうな札ほど、捨てたくない
// DENY：捨てる札を次の人が使う得への重み。FLIP：伏せた札をめくる手の、情報の分の加点（期待値の点で）
export const TUNING = { deny: 0.4, flip: 1, end: 3 };

function makeDenial(view, model) {
    const count = view.players.length;
    const next = view.players[(view.you + 1) % count];
    const base = model.ev(next.grid);
    const cache = new Map();
    return (card) => {
        if (!card) return 0;
        const rank = rankOf(card);
        if (!cache.has(rank)) {
            let best = base;
            for (let pos = 0; pos < GRID_SIZE; pos++) best = Math.min(best, model.ev(with1(next.grid, pos, rank + 'S')));
            cache.set(rank, TUNING.deny * (base - best));
        }
        return cache.get(rank);
    };
}

// めくる伏せた札：同じ列の相手が表で、点が高い列を優先する（そろえたい列）
function chooseFlip(grid, random) {
    const candidates = downs(grid);
    const score = (pos) => {
        const partner = grid[partnerOf(pos)];
        return partner ? 1 + RANK_POINTS[rankOf(partner)] / 10 : 0;
    };
    const best = Math.max(...candidates.map(score));
    return pick(candidates.filter(pos => score(pos) === best), random);
}

// 最初に表にする札：まだ表のない列から選ぶ
function chooseReveal(grid, random) {
    const candidates = downs(grid);
    const fresh = candidates.filter(pos => !grid[partnerOf(pos)]);
    return pick(fresh.length > 0 ? fresh : candidates, random);
}

function strongDraw(view) {
    const grid = view.players[view.you].grid;
    const model = buildModel(view);
    const denial = makeDenial(view, model);
    const base = model.ev(grid);
    const bonus = view.ender === null && downs(grid).length > 0 ? TUNING.flip : 0;
    const bestSwap = (card) => {
        let best = Infinity;
        for (let pos = 0; pos < GRID_SIZE; pos++) best = Math.min(best, model.ev(with1(grid, pos, card)) + denial(grid[pos]));
        return best;
    };
    const takeValue = bestSwap(view.top);
    if (view.drawCount === 0 && view.discardCount <= 1) return { type: 'take' };
    let deckValue = 0;
    for (const rank of RANKS) {
        if (model.counts[rank] === 0) continue;
        const card = rank + 'S';
        deckValue += model.counts[rank] / model.total * Math.min(bestSwap(card), base - bonus + denial(card));
    }
    return takeValue < deckValue ? { type: 'take' } : { type: 'draw' };
}

// 6枚すべてを表にして終わらせる手は、ほかの人の最少の見込みより悪いと、相手に最後の1手をあげて負けやすい。その分を減点する
function endPenalty(view, model, score) {
    if (view.ender !== null) return 0;
    const others = view.players.filter(p => p.id !== view.you).map(p => model.ev(p.grid));
    return TUNING.end * Math.max(0, score - (Math.min(...others) - 1));
}

function strongPlace(view, random) {
    const grid = view.players[view.you].grid;
    const model = buildModel(view);
    const denial = makeDenial(view, model);
    const held = view.held;
    const options = [];
    for (let pos = 0; pos < GRID_SIZE; pos++) {
        const next = with1(grid, pos, held);
        const closes = next.every(Boolean);
        const score = model.ev(next);
        options.push({ command: { type: 'swap', pos }, value: score + denial(grid[pos]) + (closes ? endPenalty(view, model, score) : 0) });
    }
    if (view.holding.source === 'deck') {
        const hasDown = downs(grid).length > 0;
        const bonus = view.ender === null && hasDown ? TUNING.flip : 0;
        const closes = downs(grid).length === 1;
        const base = model.ev(grid);
        options.push({ command: { type: 'discard', pos: hasDown ? chooseFlip(grid, random) : null }, value: base - bonus + denial(held) + (closes ? endPenalty(view, model, base) : 0) });
    }
    const best = Math.min(...options.map(o => o.value));
    return pick(options.filter(o => o.value <= best + 1e-9), random).command;
}

// ---- ふつう ----

// card を pos に置いたときの、見えている点の減り（正なら得）。同じ列がそろえば、その列は0点
function gainAt(grid, pos, card) {
    const partner = grid[partnerOf(pos)];
    const current = grid[pos];
    const before = current ? RANK_POINTS[rankOf(current)] : AVERAGE_DOWN;
    const partnerPoints = partner ? RANK_POINTS[rankOf(partner)] : AVERAGE_DOWN;
    const matchedBefore = partner && current && rankOf(partner) === rankOf(current);
    if (matchedBefore) return -Infinity; // そろっている列は崩さない
    if (partner && rankOf(partner) === rankOf(card)) return before + partnerPoints; // そろえば、2枚とも0点
    return before - RANK_POINTS[rankOf(card)];
}

function normalDraw(view) {
    const grid = view.players[view.you].grid;
    const top = view.top;
    let best = -Infinity;
    for (let pos = 0; pos < GRID_SIZE; pos++) best = Math.max(best, gainAt(grid, pos, top));
    const cheap = RANK_POINTS[rankOf(top)] <= 1 && best > 0;
    const matches = best >= 6 && ups(grid).some(pos => rankOf(grid[pos]) === rankOf(top));
    const drawable = view.drawCount > 0 || view.discardCount > 1;
    return !drawable || cheap || matches || best >= 8 ? { type: 'take' } : { type: 'draw' };
}

function normalPlace(view, random) {
    const grid = view.players[view.you].grid;
    const held = view.held;
    const gains = Array.from({ length: GRID_SIZE }, (_, pos) => gainAt(grid, pos, held));
    const best = Math.max(...gains);
    const fromDeck = view.holding.source === 'deck';
    const hasDown = downs(grid).length > 0;
    const heldPoints = RANK_POINTS[rankOf(held)];
    // 列がそろう置き場所、または、点がはっきり下がる置き場所があれば入れ替える
    if (best >= 4 || (!fromDeck && best > 0)) {
        const list = gains.map((g, pos) => (g === best ? pos : -1)).filter(pos => pos >= 0);
        return { type: 'swap', pos: pick(list, random) };
    }
    // 低い札は、伏せた札のところへ置く（伏せた札は平均より悪いと見る）
    if (heldPoints <= 3 && hasDown) return { type: 'swap', pos: chooseFlip(grid, random) };
    if (fromDeck) return { type: 'discard', pos: hasDown ? chooseFlip(grid, random) : null };
    // 捨て札から取った札は、必ず入れ替える：いちばん損が少ない位置へ
    const list = gains.map((g, pos) => (g === best ? pos : -1)).filter(pos => pos >= 0);
    return { type: 'swap', pos: pick(list, random) };
}

// ---- でたらめ ----

function randomDraw(view, random) {
    const drawable = view.drawCount > 0 || view.discardCount > 1;
    return !drawable || random() < 0.4 ? { type: 'take' } : { type: 'draw' };
}

function randomPlace(view, random) {
    const grid = view.players[view.you].grid;
    if (view.holding.source === 'deck' && random() < 0.4) {
        return { type: 'discard', pos: downs(grid).length > 0 ? pick(downs(grid), random) : null };
    }
    return { type: 'swap', pos: Math.floor(random() * GRID_SIZE) };
}

// ---- 手を決める ----

export function decide(view, random, profile = PROFILES.normal) {
    const kind = resolve(profile, random).kind;
    const grid = view.players[view.you].grid;
    if (view.step === 'setup') {
        return { type: 'reveal', pos: kind === 'random' ? pick(downs(grid), random) : chooseReveal(grid, random) };
    }
    if (view.step === 'draw') {
        if (kind === 'strong') return strongDraw(view);
        if (kind === 'normal') return normalDraw(view);
        return randomDraw(view, random);
    }
    if (kind === 'strong') return strongPlace(view, random);
    if (kind === 'normal') return normalPlace(view, random);
    return randomPlace(view, random);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat), cpuRandom(game, seat), profile);
}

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
    if (game.step === 'setup') return game.applyCommand(seat, { type: 'reveal', pos: game.downPositions(seat)[0] });
    if (game.step === 'draw') return game.applyCommand(seat, { type: 'take' });
    return game.applyCommand(seat, { type: 'swap', pos: 0 });
}

// ヒント：自分の番に、CPU（つよいの決め方）が選ぶ手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
