/**
 * CPU の手を決める（DOM に依存しない）
 * 手はビュー（その席に見える情報）だけから決めるので、ほかの人の手札・山札・隠した株は使わない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ
 * - ふつう：ホテルを建て、持っているホテルの株を少しずつ買う
 * - つよい：配当の順位・値上がり・合併を見込んで、置く土地と買う株を選ぶ
 * - ヒント：つよいと同じ
 */

import { createGameView } from './game-view.js';
import { HOTELS, LONE, SAFE_SIZE, STOCKS, CELLS, analyze, playable, priceOf, bonusesFor, neighbors } from './hotel.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);
const pickOne = (list, random) => list[Math.floor(random() * list.length)];
const none = () => HOTELS.map(() => 0);

// 見えない株は、銀行にない分をほかの人で等分したとみなす
function holdingsOf(view) {
    const me = view.players[view.you];
    return view.players.map(p => p.shares ? [...p.shares] : view.bank.map((left, h) => Math.max(0, (STOCKS - left - me.shares[h]) / (view.players.length - 1))));
}

function decidePlace(view, random, kind) {
    const list = view.hand.filter(c => playable(view.grid, c));
    if (kind === 'easy') return { type: 'place', cell: pickOne(list, random) };
    if (kind === 'normal') {
        const found = list.filter(c => analyze(view.grid, c).type === 'found');
        const mine = list.filter(c => {
            const a = analyze(view.grid, c);
            return a.type === 'grow' && view.players[view.you].shares[a.hotel] > 0;
        });
        const good = found.length ? found : mine;
        return { type: 'place', cell: pickOne(good.length && random() < 0.8 ? good : list, random) };
    }
    const holdings = holdingsOf(view);
    let best = null;
    for (const cell of list) {
        const v = placeValue(view, holdings, cell);
        if (!best || v > best.v) best = { cell, v };
    }
    return { type: 'place', cell: best.cell };
}

// 持ち株の値打ち（株の値段と、今の順位でもらえる配当の見込み）
function hotelWorth(view, holdings, seat, hotel, size) {
    if (size < 2) return holdings[seat][hotel] * 120;
    const bonus = bonusesFor(hotel, size, holdings.map(h => h[hotel]))[seat];
    return holdings[seat][hotel] * priceOf(hotel, size) + bonus * 0.7;
}

function placeValue(view, holdings, cell) {
    const a = analyze(view.grid, cell);
    const sizes = view.sizes;
    const seats = view.players.map((_, i) => i);
    const diff = (gain) => gain(view.you) - seats.filter(s => s !== view.you).reduce((sum, s) => sum + gain(s), 0) / (seats.length - 1) * 0.7;
    if (a.type === 'grow') {
        const size = sizes[a.hotel];
        return diff(s => hotelWorth(view, holdings, s, a.hotel, size + 1 + a.lone.length) - hotelWorth(view, holdings, s, a.hotel, size));
    }
    if (a.type === 'found') return 900 + a.lone.length * 100;
    if (a.type === 'merge') {
        const [survivor, ...defunct] = a.hotels;
        const merged = a.hotels.reduce((sum, h) => sum + sizes[h], 1 + a.lone.length);
        return diff(s => {
            let v = hotelWorth(view, holdings, s, survivor, merged) - hotelWorth(view, holdings, s, survivor, sizes[survivor]);
            for (const h of defunct) {
                const bonus = bonusesFor(h, sizes[h], holdings.map(x => x[h]))[s];
                // 配当はすぐ手に入るので、そのまま数える。株は売れる
                v += bonus + holdings[s][h] * priceOf(h, sizes[h]) - hotelWorth(view, holdings, s, h, sizes[h]);
            }
            return v;
        });
    }
    // 土地だけ：となりに相手が得をする土地ができるほど避ける
    return -20 - neighbors(cell).length;
}

function decideFound(view, random, kind) {
    const free = view.sizes.map((s, h) => (s === 0 ? h : null)).filter(h => h !== null);
    if (kind !== 'strong') return { type: 'found', hotel: pickOne(free, random) };
    const me = view.players[view.you];
    const score = (h) => me.shares[h] * 1000 + HOTELS[h].tier * 100;
    return { type: 'found', hotel: free.sort((a, b) => score(b) - score(a))[0] };
}

function decideSurvivor(view, random, kind) {
    const list = view.pending.choices;
    if (kind !== 'strong') return { type: 'survivor', hotel: pickOne(list, random) };
    const me = view.players[view.you];
    // 持ち株の少ないほうを消すと損なので、配当が大きく出るほうを消す
    return { type: 'survivor', hotel: [...list].sort((a, b) => me.shares[a] - me.shares[b] || HOTELS[b].tier - HOTELS[a].tier)[list.length - 1] };
}

function decideSettle(view, random, kind) {
    const { current, survivor, sizes } = view.pending;
    const me = view.players[view.you];
    const held = me.shares[current];
    const tradable = Math.min(Math.floor(held / 2), view.bank[survivor]) * 2;
    if (kind === 'easy') {
        const trade = Math.floor(random() * (tradable / 2 + 1)) * 2;
        return { type: 'settle', sell: Math.floor(random() * (held - trade + 1)), trade };
    }
    if (kind === 'normal') {
        const trade = random() < 0.3 ? tradable : 0;
        return { type: 'settle', sell: held - trade, trade };
    }
    const grown = sizes.reduce((sum, s, h) => sum + (h === survivor || h === current ? s : 0), 1);
    const trade = priceOf(survivor, grown) * 1.15 >= priceOf(current, sizes[current]) * 2 && me.cash > 1200 ? tradable : 0;
    return { type: 'settle', sell: held - trade, trade };
}

// このホテルが合併でなくなりそうか（となり合う大きいホテルまでの土地の近さ）
function mergeRisk(view, hotel) {
    if (view.sizes[hotel] >= SAFE_SIZE) return 0;
    for (let c = 0; c < CELLS; c++) {
        if (view.grid[c] !== null) continue;
        const around = neighbors(c).map(n => view.grid[n]);
        if (around.includes(hotel) && around.some(v => v !== null && v !== LONE && v !== hotel && view.sizes[v] >= view.sizes[hotel])) return 1;
    }
    return 0;
}

function decideBuy(view, random, kind) {
    const me = view.players[view.you];
    const stocks = none();
    let cash = me.cash;
    const can = (h) => view.sizes[h] >= 2 && view.bank[h] > stocks[h] && priceOf(h, view.sizes[h]) <= cash;
    const take = (h) => {
        stocks[h]++;
        cash -= priceOf(h, view.sizes[h]);
    };
    const all = HOTELS.map((_, h) => h);
    if (kind === 'easy') {
        const count = Math.floor(random() * 4);
        for (let i = 0; i < count; i++) {
            const list = all.filter(can);
            if (list.length) take(pickOne(list, random));
        }
        return { type: 'buy', stocks };
    }
    if (kind === 'normal') {
        const count = cash > 3000 ? 2 + Math.floor(random() * 2) : cash > 1200 ? 1 : 0;
        for (let i = 0; i < count; i++) {
            const list = all.filter(can);
            if (!list.length) break;
            const own = list.filter(h => me.shares[h] + stocks[h] > 0);
            take(pickOne(own.length && random() < 0.6 ? own : list, random));
        }
        return { type: 'buy', stocks };
    }
    const holdings = holdingsOf(view);
    const risk = all.map(h => mergeRisk(view, h));
    const tail = view.sizes.some(s => s >= 18);
    for (let i = 0; i < 3; i++) {
        let best = null;
        for (const h of all.filter(can)) {
            const size = view.sizes[h];
            const price = priceOf(h, size);
            const bonus = () => bonusesFor(h, size, holdings.map(x => x[h]))[view.you];
            const before = bonus();
            holdings[view.you][h]++;
            const after = bonus();
            holdings[view.you][h]--;
            // 大きさがこれから増えると見込む値上がり。合併が近いと配当が早く入る
            const growth = tail ? 0 : priceOf(h, size + (size >= SAFE_SIZE ? 6 : 3)) - price;
            const top = Math.max(0, ...holdings.filter((_, s) => s !== view.you).map(x => x[h]));
            // 追いつけないほど離されたホテルは、値上がりだけを見る
            const reach = holdings[view.you][h] + 3 >= top ? 1 : 0.3;
            const score = ((after - before) * (0.5 + 0.5 * risk[h]) + growth + reach * price * (0.5 + risk[h] * 0.6)) / price;
            const reserve = risk[h] || tail ? 0 : 700;
            if (cash - price >= reserve && score > 0.3 && (!best || score > best.score)) best = { h, score };
        }
        if (!best) break;
        take(best.h);
        holdings[view.you][best.h]++;
    }
    return { type: 'buy', stocks };
}

const DECIDE = { place: decidePlace, found: decideFound, survivor: decideSurvivor, settle: decideSettle, buy: decideBuy };

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return DECIDE[game.phase](createGameView(game, seat, { since: game.logTotal }), cpuRandom(game, seat), profile.kind);
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const move = choose(game, seat, profile);
    return move ? game.applyCommand(seat, move) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}

