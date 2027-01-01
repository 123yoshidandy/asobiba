/**
 * CPU（DOM に依存しない）。1つずつ命令を決める（その場の盤面から毎回考える）
 *
 *   1. 達成できる目標があれば達成する
 *   2. 天気の効果を決める（雨は目標に効く区画、嵐は要る色の竹、雲は庭師の目標に要る改良）
 *   3. 区画を引いたら、区画の目標と灌漑のしやすさで置く札と場所を選ぶ
 *   4. 行動の候補（庭師・パンダ・灌漑・区画・目標を引く）を見積もり、いちばん良いものを取る
 *   5. 取れる行動がなければ手番を終える
 * 強すぎないように、行き先の見落としと見積もりのぶれを入れる。
 * つよいは、そのうえで打てる命令を少し先まで試し打ちして選び直す（見えない札と天気は混ぜ直す）。
 * CPU の判断には、ゲームの乱数を使わない（状態から作った別の乱数を使う）
 */

import { CARDS, CARD_TYPES, COLORS, IMPROVEMENTS, MAX_BAMBOO, PLOTS, SHAPES, HAND_LIMIT, WEATHERS } from './data.js';
import Game, { key, neighbors, rotations } from './game.js';
import { progressOf } from './progress.js';
import { createRandom, shuffle } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

// easy は、randomRate の割合で、打てる手から無作為に選ぶ（残りはふつうと同じ判断）
export const CPU_STYLES = {
    easy: { overlook: 0.12, noise: 0.8, randomRate: 0.85 },
    normal: { overlook: 0.12, noise: 0.8 },
    strong: {
        overlook: 0, noise: 0, focus: true,
        rollout: { budget: 30, keep: 4, rounds: 2, turns: 5, spots: 6, edges: 3, power: 2, hand: 0.6, card: 0.3, rival: 0.5, win: 20, prior: 0.3 }
    },
    playout: { overlook: 0, noise: 0, focus: true }
};
// オンライン対戦のサーバー用。人の番になるまで CPU の手を続けて計算するので、試し打ちの回数を減らす
export const ONLINE_STYLES = { ...CPU_STYLES, strong: { ...CPU_STYLES.strong, rollout: { ...CPU_STYLES.strong.rollout, budget: 8, keep: 3, turns: 3, spots: 3, edges: 1, moves: 2 } } };
// CPU が3人いると続けて計算する手が多いので、さらに減らす
const CROWDED_STYLES = { ...ONLINE_STYLES, strong: { ...ONLINE_STYLES.strong, rollout: { ...ONLINE_STYLES.strong.rollout, budget: 6, keep: 2, spots: 2, moves: 1 } } };
export const onlineStyle = (game, level) => (game.players.filter(p => p.isCPU).length >= 3 ? CROWDED_STYLES : ONLINE_STYLES)[level];
const RANDOM_ROUNDS = 30;
export { CPU_LEVELS };

// 旧い強さの名前（hard・expert・practice など）を今の3つに読み替える。保存・部屋の復元・画面の選択で使う
export const normalizeLevel = createNormalizeLevel();

function cpuRandom(game, seat) {
    const seed = (game.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0;
    return createRandom(seed);
}

const xy = ([q, r]) => ({ q, r });
const handCards = (game, seat) => game.players[seat].hand.map(id => CARDS[id]);

// パンダの目標で、まだ要る色の本数
function pandaNeeds(game, seat) {
    const need = { green: 0, yellow: 0, pink: 0 };
    for (const card of handCards(game, seat)) {
        if (card.type !== 'panda') continue;
        for (const c of COLORS) need[c] += card.need[c];
    }
    const eaten = game.players[seat].eaten;
    return Object.fromEntries(COLORS.map(c => [c, Math.max(0, need[c] - eaten[c])]));
}

// 庭師の目標に合う区画か（色と改良の条件）
const fitsGardener = (card, t) => t.color === card.color && (
    card.improvement === 'any' || (card.improvement === 'none' ? !t.improvement : t.improvement === card.improvement));

// 竹の高さが変わったときの、庭師の目標への近づき方
function bambooValue(game, seat, changes, gardenerAt) {
    let value = 0;
    const needs = pandaNeeds(game, seat);
    for (const { tile, before, after } of changes) {
        for (const card of handCards(game, seat)) {
            if (card.type !== 'gardener' || !fitsGardener(card, tile)) continue;
            const good = h => (h <= card.height ? h : card.height - (h - card.height) * 2);
            value += (good(after) - good(before)) * (card.points / 4);
            if (after === card.height && card.count === 1 && gardenerAt === key(tile.q, tile.r)) value += card.points * 1.5;
        }
        // パンダの目標に要る色の竹が増える
        if (needs[tile.color] > 0) value += (after - before) * 0.4;
    }
    return value;
}

// 庭師を (q, r) に動かしたときの見積もり
function gardenerValue(game, seat, [q, r]) {
    const here = game.tileAt(q, r);
    if (!here || here.color === 'pond') return -0.5;
    const changes = [];
    for (const t of [here, ...neighbors(q, r).map(n => game.tileAt(...n)).filter(t => t && t.color === here.color)]) {
        if (!game.isIrrigated(t.q, t.r) || t.bamboo >= MAX_BAMBOO) continue;
        const after = Math.min(MAX_BAMBOO, t.bamboo + (t.improvement === 'fertilizer' ? 2 : 1));
        changes.push({ tile: t, before: t.bamboo, after });
    }
    let value = bambooValue(game, seat, changes, key(q, r)) + changes.length * 0.15;
    // 高さ3を何本もそろえる目標：庭師が乗っていて、もうそろっていれば
    for (const card of handCards(game, seat)) {
        if (card.type !== 'gardener' || card.count === 1) continue;
        const after = t => changes.find(c => c.tile === t)?.after ?? t.bamboo;
        const exact = game.plots().filter(t => fitsGardener(card, t) && after(t) === card.height);
        if (exact.length >= card.count && exact.some(t => t.q === q && t.r === r)) value += card.points * 1.5;
    }
    return value;
}

// パンダを (q, r) に動かしたときの見積もり
function pandaValue(game, seat, [q, r]) {
    const t = game.tileAt(q, r);
    if (!t || t.color === 'pond' || t.bamboo === 0 || t.improvement === 'enclosure') return -0.5;
    const needs = pandaNeeds(game, seat);
    let value = needs[t.color] > 0 ? 3 : 0.6;
    // その色を食べると達成できるパンダの目標
    const eaten = { ...game.players[seat].eaten, [t.color]: game.players[seat].eaten[t.color] + 1 };
    for (const card of handCards(game, seat)) {
        if (card.type === 'panda' && COLORS.every(c => eaten[c] >= card.need[c])) value += card.points;
    }
    // 自分の庭師の目標に使う竹を減らすのは損
    for (const card of handCards(game, seat)) {
        if (card.type === 'gardener' && fitsGardener(card, t) && t.bamboo <= card.height) value -= card.points / 3;
    }
    return value;
}

// 水路の見積もり：新しく灌漑される区画
function irrigationValue(game, seat, [a, b]) {
    let value = 0.3;
    for (const p of [a, b]) {
        const t = game.tileAt(...p);
        if (t && !game.isIrrigated(...p)) {
            value += 1.6;
            for (const card of handCards(game, seat)) {
                if (card.type === 'plot' && card.colors.includes(t.color)) value += 0.8;
                if (card.type === 'gardener' && fitsGardener(card, t)) value += 0.8;
            }
        }
    }
    return value;
}

// 区画を置く場所の見積もり
function plotPlacementValue(game, seat, plotId, [q, r]) {
    const plot = PLOTS[plotId];
    let value = 0;
    const nearPond = neighbors(q, r).some(([a, b]) => a === 0 && b === 0);
    if (nearPond || plot.improvement === 'watershed') value += 1.2; // すぐ灌漑されて竹が生える
    for (const card of handCards(game, seat)) {
        if (card.type === 'plot' && card.colors.includes(plot.color)) {
            const same = neighbors(q, r).filter(n => game.tileAt(...n)?.color === plot.color).length;
            value += 0.6 + same * 0.7;
        }
        if (card.type === 'gardener' && fitsGardener(card, { ...plot, improvement: plot.improvement })) value += 0.8;
        if (card.type === 'panda' && card.need[plot.color] > 0) value += 0.3;
    }
    // 同じ色が隣り合うと、庭師で一緒に育つ
    value += neighbors(q, r).filter(n => game.tileAt(...n)?.color === plot.color).length * 0.25;
    return value;
}

function best(list, score, style, random) {
    let candidates = list.filter(() => random() >= style.overlook);
    if (candidates.length === 0 && list.length) candidates = [list[Math.floor(random() * list.length)]];
    let top = null;
    let topValue = -Infinity;
    for (const item of candidates) {
        const value = score(item) + (random() * 2 - 1) * style.noise;
        if (value > topValue) {
            topValue = value;
            top = item;
        }
    }
    return top === null ? null : { item: top, value: topValue };
}

// 打てる手からランダムに選ぶ。やさしいの CPU が使い、テストと測定でも使う
export function randomCommand(game, random) {
    const pick = list => list[Math.floor(random() * list.length)];
    const seat = game.current;
    const turn = game.turnState;
    const completable = game.players[seat].hand.filter(id => game.canComplete(seat, id));
    if (completable.length) return { type: 'complete', card: completable[0] };
    if (turn.pending === 'choice') return { type: 'weather', weather: pick(WEATHERS.filter(w => w !== 'choice' && game.weatherHasTarget(w))) };
    if (turn.pending === 'rain') return random() < 0.2 ? { type: 'skip' } : { type: 'rain', ...xy(pick(game.rainSpots())) };
    if (turn.pending === 'storm') return random() < 0.2 ? { type: 'skip' } : { type: 'storm', ...xy(pick(game.plots().map(t => [t.q, t.r]))) };
    if (turn.pending === 'clouds') {
        const spot = pick(game.improvableSpots());
        const kinds = IMPROVEMENTS.filter(i => game.tokens[i] > 0);
        if (kinds.length) return { type: 'improve', improvement: pick(kinds), ...xy(spot) };
        const movable = game.plots().filter(t => t.improvement && !t.fixed);
        return movable.length ? { type: 'improve', from: [movable[0].q, movable[0].r], ...xy(spot) } : { type: 'skip' };
    }
    if (turn.drawn) return { type: 'placePlot', choice: Math.floor(random() * turn.drawn.length), ...xy(pick(game.plotSpots())) };
    const actions = game.availableActions();
    if (actions.length === 0 || game.canEndTurn() && random() < 0.1) return { type: 'endTurn' };
    const action = pick(actions);
    if (action === 'plot') return { type: 'drawPlots' };
    if (action === 'irrigation') {
        const [a, b] = pick(game.irrigationSpots());
        return { type: 'irrigate', a, b };
    }
    if (action === 'gardener') return { type: 'gardener', ...xy(pick(game.reachable(game.gardener))) };
    if (action === 'panda') return { type: 'panda', ...xy(pick(game.reachable(game.panda))) };
    return { type: 'drawObjective', kind: pick(CARD_TYPES.filter(t => game.decks[t].length)) };
}


// ---- つよい：少し先まで試し打ち ----

// 区画の目標の形を、向きごとに、最初のマスからの位置にしたもの
const FORMS = Object.fromEntries(Object.entries(SHAPES).map(([name, cells]) =>
    [name, rotations(cells).map(form => form.map(([q, r]) => [q - form[0][0], r - form[0][1]]))]));

// 盤面（区画・水路・改良）から決まる答えの控え。盤面が変わったら、作り直す
const boardCache = () => ({ spots: null, edges: null, wet: new Map(), shapes: new Map() });

// 試し打ち用のゲーム。ルールは Game のままで、何度も調べる答えを、盤面が変わるまで覚えておく
class Sim extends Game {
    plots() {
        return (this.plotList ??= super.plots()); // 区画の実体を持つので、写しごとに覚える
    }

    plotSpots() {
        return (this.board.spots ??= super.plotSpots());
    }

    irrigationSpots() {
        return (this.board.edges ??= super.irrigationSpots());
    }

    isIrrigated(q, r) {
        const at = q * 1024 + r;
        let wet = this.board.wet.get(at);
        if (wet === undefined) this.board.wet.set(at, wet = super.isIrrigated(q, r));
        return wet;
    }

    // Game の plotDone と同じ答え。最初のマスの色が合う区画からだけ調べる
    plotDone(card) {
        let done = this.board.shapes.get(card);
        if (done !== undefined) return done;
        const { colors } = card;
        const forms = FORMS[card.shape];
        done = this.plots().some(t => t.color === colors[0] && this.isIrrigated(t.q, t.r) && forms.some(form => {
            for (let i = 1; i < form.length; i++) {
                const q = t.q + form[i][0];
                const r = t.r + form[i][1];
                const tile = this.tileAt(q, r);
                if (!tile || tile.color !== colors[i] || !this.isIrrigated(q, r)) return false;
            }
            return true;
        }));
        this.board.shapes.set(card, done);
        return done;
    }

    // 区画・水路・改良を置いたときは、必ずここを通る
    updateIrrigation() {
        this.board = boardCache();
        this.plotList = null;
        super.updateIrrigation();
    }
}

// 試し打ち用の写し。見えない札（ほかの人の手札の目標・目標と区画の山）は、種類ごとに並べ直してから混ぜて配り直す
// board は、同じ局面から作る写しどうしで分け合う控え
export function imagine(game, seat, seed, board = boardCache()) {
    const sim = Object.create(Sim.prototype);
    const random = createRandom(seed);
    // 書き換える中身だけ写す（structuredClone より速い）。差し込まれた関数は持たない
    for (const [name, value] of Object.entries(game)) {
        if (typeof value !== 'function') sim[name] = value;
    }
    sim.tiles = Object.fromEntries(Object.entries(game.tiles).map(([k, t]) => [k, { ...t }]));
    sim.channels = { ...game.channels };
    sim.tokens = { ...game.tokens };
    sim.decks = Object.fromEntries(CARD_TYPES.map(type => [type, [...game.decks[type]]]));
    sim.players = game.players.map(p => ({ ...p, hand: [...p.hand], done: [...p.done], eaten: { ...p.eaten } }));
    sim.turnState = { ...game.turnState, actions: [...game.turnState.actions], drawn: game.turnState.drawn && [...game.turnState.drawn] };
    sim.finalRound = game.finalRound && { ...game.finalRound };
    sim.random = random;
    sim.board = board;
    sim.plotList = null;
    sim.commands = [...game.commands]; // CPU の乱数の種に手数を使う
    sim.logs = [];
    const others = sim.players.filter(p => p.seat !== seat);
    for (const type of CARD_TYPES) {
        const hidden = others.flatMap(p => p.hand.filter(id => CARDS[id].type === type));
        const pool = shuffle([...sim.decks[type], ...hidden].sort(), random);
        for (const p of others) p.hand = p.hand.map(id => (CARDS[id].type === type ? pool.pop() : id));
        sim.decks[type] = pool;
    }
    sim.plotDeck = shuffle([...sim.plotDeck].sort((a, b) => a - b), random);
    return sim;
}

// 候補の命令（区画の置き方と水路は、見積もりの良いものに絞る）
function candidates(game, seat, o) {
    const turn = game.turnState;
    const top = (list, score, n) => list.map(item => [item, score(item)]).sort((a, b) => b[1] - a[1]).slice(0, n).map(e => e[0]);
    if (turn.pending === 'choice') return WEATHERS.filter(w => w !== 'choice' && game.weatherHasTarget(w)).map(weather => ({ type: 'weather', weather }));
    if (turn.pending === 'rain') return [...game.rainSpots().map(p => ({ type: 'rain', ...xy(p) })), { type: 'skip' }];
    if (turn.pending === 'storm') return [...game.plots().map(t => ({ type: 'storm', q: t.q, r: t.r })), { type: 'skip' }];
    if (turn.pending === 'clouds') return null;
    if (turn.drawn) {
        const options = turn.drawn.flatMap((plotId, choice) => game.plotSpots().map(spot => ({ choice, plotId, spot })));
        return top(options, x => plotPlacementValue(game, seat, x.plotId, x.spot), o.spots)
            .map(x => ({ type: 'placePlot', choice: x.choice, ...xy(x.spot) }));
    }
    const list = [];
    const actions = game.availableActions();
    // moves：庭師とパンダの行き先を、見積もりの良いものに絞る数（オンライン用。ふだんは全部）
    const moves = (from, score) => (o.moves ? top(game.reachable(from), score, o.moves) : game.reachable(from));
    if (actions.includes('gardener')) list.push(...moves(game.gardener, p => gardenerValue(game, seat, p)).map(p => ({ type: 'gardener', ...xy(p) })));
    if (actions.includes('panda')) list.push(...moves(game.panda, p => pandaValue(game, seat, p)).map(p => ({ type: 'panda', ...xy(p) })));
    if (actions.includes('irrigation')) {
        list.push(...top(game.irrigationSpots(), e => irrigationValue(game, seat, e), o.edges).map(([a, b]) => ({ type: 'irrigate', a, b })));
    }
    if (actions.includes('plot')) list.push({ type: 'drawPlots' });
    if (actions.includes('objective')) {
        list.push(...CARD_TYPES.filter(t => game.decks[t].length > 0).map(kind => ({ type: 'drawObjective', kind })));
    }
    if (game.canEndTurn()) list.push({ type: 'endTurn' });
    return list;
}

// その席から見た盤面の値打ち：達成した点と、手札の目標の進み具合
function evaluate(game, seat, o) {
    const points = s => game.scoreOf(s).total;
    let value = points(seat);
    for (const id of game.players[seat].hand) {
        const ratio = progressOf(game, seat, id).ratio;
        value += CARDS[id].points * ratio ** o.power * o.hand;
    }
    value += game.players[seat].hand.length * o.card;
    const rival = Math.max(...game.players.filter(p => p.seat !== seat).map(p => points(p.seat)));
    value -= rival * o.rival;
    if (game.isOver) value += game.result.winners.includes(seat) ? o.win : -o.win;
    return value;
}

// 揺れのない判断で、turns 手番ぶん進める
function playOut(sim, turns) {
    let ended = 0;
    let guard = 0;
    while (!sim.isOver && ended < turns && guard++ < 200) {
        const command = heuristicCommand(sim, sim.current, CPU_STYLES.playout);
        if (!sim.applyCommand(sim.current, command)) break;
        if (command.type === 'endTurn') ended++;
    }
    return sim;
}

function rolloutCommand(game, seat, o, prior) {
    const list = candidates(game, seat, o);
    if (!list || list.length < 2) return prior;
    const same = JSON.stringify(prior);
    const seed = (Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0;
    const players = game.players.length;
    let entries = list.map(command => ({ command, total: JSON.stringify(command) === same ? o.prior : 0, sum: 0, n: 0 }));
    const board = boardCache(); // 試し打ちする写しは、どれも同じ盤面から始まる
    const run = (entry, n) => {
        const sim = imagine(game, seat, (seed + n * 7919) >>> 0, board);
        if (!sim.applyCommand(seat, entry.command)) return;
        playOut(sim, Math.min(o.rounds * players, o.turns));
        entry.sum += evaluate(sim, seat, o);
        entry.n++;
    };
    const score = e => (e.n ? e.sum / e.n + e.total : -Infinity);
    // 全部を少しずつ試し、良いものに絞って試し足す
    let n = 0;
    for (const size of [list.length, o.keep]) {
        entries = entries.sort((a, b) => score(b) - score(a)).slice(0, size);
        const times = Math.max(1, Math.floor(o.budget / entries.length));
        for (let k = 0; k < times; k++, n++) entries.forEach(entry => run(entry, n));
    }
    return entries.sort((a, b) => score(b) - score(a))[0].command;
}

// CPU の命令を決める
export function chooseCommand(game, seat = game.current, style = CPU_STYLES.normal) {
    const command = heuristicCommand(game, seat, style);
    if (!style.rollout || command.type === 'complete') return command;
    return rolloutCommand(game, seat, style.rollout, command);
}

function heuristicCommand(game, seat, style) {
    const random = cpuRandom(game, seat);
    // 無作為な手ばかりでは終わらない形（手札が達成できない目標で埋まる）があるので、長引いたらふつうの判断に切り替える
    if (style.randomRate && game.round <= RANDOM_ROUNDS && random() < style.randomRate) return randomCommand(game, random);
    const turn = game.turnState;
    const player = game.players[seat];

    // 1. 達成できる目標
    const done = player.hand.find(id => game.canComplete(seat, id));
    if (done) return { type: 'complete', card: done };

    // 2. 天気
    if (turn.pending === 'choice') {
        const wantRain = handCards(game, seat).some(c => c.type === 'gardener') && game.rainSpots().length > 0;
        return { type: 'weather', weather: wantRain ? 'rain' : 'sun' };
    }
    if (turn.pending === 'rain') {
        const pick = best(game.rainSpots(), p => {
            const t = game.tileAt(...p);
            const after = Math.min(MAX_BAMBOO, t.bamboo + (t.improvement === 'fertilizer' ? 2 : 1));
            return bambooValue(game, seat, [{ tile: t, before: t.bamboo, after }], key(...game.gardener));
        }, style, random);
        return pick ? { type: 'rain', ...xy(pick.item) } : { type: 'skip' };
    }
    if (turn.pending === 'storm') {
        const pick = best(game.plots().map(t => [t.q, t.r]), p => pandaValue(game, seat, p), style, random);
        return pick && pick.value > 0 ? { type: 'storm', ...xy(pick.item) } : { type: 'skip' };
    }
    if (turn.pending === 'clouds') return cloudsCommand(game, seat);

    // 3. 引いた区画を置く
    if (turn.drawn) {
        const options = [];
        turn.drawn.forEach((plotId, choice) => {
            for (const spot of game.plotSpots()) options.push({ choice, plotId, spot });
        });
        const pick = best(options, o => plotPlacementValue(game, seat, o.plotId, o.spot), style, random) ?? { item: options[0] };
        return { type: 'placePlot', choice: pick.item.choice, ...xy(pick.item.spot) };
    }

    // 4. 行動
    const choices = [];
    const actions = game.availableActions();
    if (actions.includes('gardener')) {
        const pick = best(game.reachable(game.gardener), p => gardenerValue(game, seat, p), style, random);
        if (pick) choices.push({ value: pick.value, command: { type: 'gardener', ...xy(pick.item) } });
    }
    if (actions.includes('panda')) {
        const pick = best(game.reachable(game.panda), p => pandaValue(game, seat, p), style, random);
        if (pick) choices.push({ value: pick.value, command: { type: 'panda', ...xy(pick.item) } });
    }
    if (actions.includes('irrigation')) {
        const pick = best(game.irrigationSpots(), e => irrigationValue(game, seat, e), style, random);
        if (pick) choices.push({ value: pick.value, command: { type: 'irrigate', a: pick.item[0], b: pick.item[1] } });
    }
    if (actions.includes('plot')) {
        const few = game.plots().length < 10;
        const plotCards = handCards(game, seat).filter(c => c.type === 'plot').length;
        choices.push({ value: (few ? 2.6 : 1.4) + plotCards * 0.5 + (random() * 2 - 1) * style.noise, command: { type: 'drawPlots' } });
    }
    if (actions.includes('objective')) {
        const h = player.hand.length;
        const value = h <= 1 ? 7 : (HAND_LIMIT - h) * (style.focus ? 2.4 : 1.1);
        // 達成しやすそうな種類：パンダは竹があれば早い、区画は庭が広いほど早い
        const kind = CARD_TYPES.filter(t => game.decks[t].length > 0)
            .sort((a, b) => kindValue(game, b) - kindValue(game, a))[0];
        choices.push({ value: value + (random() * 2 - 1) * style.noise, command: { type: 'drawObjective', kind } });
    }
    if (choices.length === 0) return { type: 'endTurn' };
    choices.sort((a, b) => b.value - a.value);
    return choices[0].command;
}

function kindValue(game, kind) {
    const bamboo = game.plots().reduce((s, t) => s + t.bamboo, 0);
    if (kind === 'panda') return 1 + bamboo * 0.1;
    if (kind === 'plot') return 0.5 + game.plots().length * 0.08;
    return 0.8 + bamboo * 0.05;
}

// 雲：庭師の目標に要る改良を、その色の区画に置く。なければ灌漑されていない区画に池の改良
function cloudsCommand(game, seat) {
    const spots = game.improvableSpots().map(p => game.tileAt(...p));
    const available = IMPROVEMENTS.filter(i => game.tokens[i] > 0);
    if (available.length === 0) return { type: 'skip' };
    for (const card of handCards(game, seat)) {
        if (card.type !== 'gardener' || !IMPROVEMENTS.includes(card.improvement) || !available.includes(card.improvement)) continue;
        const target = spots.filter(t => t.color === card.color).sort((a, b) => b.bamboo - a.bamboo)[0];
        if (target) return { type: 'improve', improvement: card.improvement, q: target.q, r: target.r };
    }
    const dry = spots.find(t => !game.isIrrigated(t.q, t.r));
    if (dry && available.includes('watershed')) return { type: 'improve', improvement: 'watershed', q: dry.q, r: dry.r };
    if (available.includes('fertilizer') && spots.length) {
        const t = spots.find(s => game.isIrrigated(s.q, s.r)) ?? spots[0];
        return { type: 'improve', improvement: 'fertilizer', q: t.q, r: t.r };
    }
    return { type: 'skip' };
}

export const isCpuTurn = game => game.phase !== 'end' && game.players[game.current].isCPU;

// 人の席のおすすめの手（ヒント。試し打ちはしない）。CPU（ふつう）と同じ判断（自分の手札と公開された情報だけ）。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.phase !== 'play' || game.current !== seat) return null;
    return chooseCommand(game, seat, CPU_STYLES.normal);
}

// CPU の番なら1つ進める。進めたら true
export function runCpuStep(game, style = CPU_STYLES.normal) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    if (game.applyCommand(seat, chooseCommand(game, seat, style))) return true;
    // 想定していない形で断られたら、いちばん単純な答えで必ず進める
    const turn = game.turnState;
    if (turn.pending) return game.applyCommand(seat, turn.pending === 'choice' ? { type: 'weather', weather: 'sun' } : { type: 'skip' });
    if (turn.drawn) return game.applyCommand(seat, { type: 'placePlot', choice: 0, ...xy(game.plotSpots()[0]) });
    if (game.canEndTurn()) return game.applyCommand(seat, { type: 'endTurn' });
    const action = game.availableActions()[0];
    if (action === 'gardener') return game.applyCommand(seat, { type: 'gardener', ...xy(game.reachable(game.gardener)[0]) });
    if (action === 'panda') return game.applyCommand(seat, { type: 'panda', ...xy(game.reachable(game.panda)[0]) });
    if (action === 'plot') return game.applyCommand(seat, { type: 'drawPlots' });
    if (action === 'irrigation') {
        const [a, b] = game.irrigationSpots()[0];
        return game.applyCommand(seat, { type: 'irrigate', a, b });
    }
    return game.applyCommand(seat, { type: 'drawObjective', kind: CARD_TYPES.find(t => game.decks[t].length) });
}

export { progressOf };
