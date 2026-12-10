/**
 * CPU の賭けを決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ。玉の出る目は決められない（運のゲームなので、強さの差は「賭け方」に出す）
 * - ゲームの乱数は使わない。賭けの揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - どの賭けも、期待値は同じ（0 の分だけ少し不利）。差が出るのは、持ち点の使い方と、順位を見た守りと攻め
 * - やさしい（easy）：無茶な大穴に、持ち点のほとんどを賭ける（数字を1〜2つ。ときどきだけ、小さな外側の賭け）
 * - ふつう（normal）：外側の賭け（赤黒・偶奇・ハイロー・ダズン・コラム）を2〜3か所に分けて、持ち点の1割ほどを賭ける
 * - つよい（strong）：順位を見る。先頭なら見送って守る。追う側なら、最後のラウンドは、追い越せる額と当たりやすい賭けを選ぶ
 *   （最後以外は、持ち点の15%ほどをダズン・コラム・外側に賭ける）。ヒントにも使う
 */

import { MIN_BET, FIXED_KEYS, betMultiplier, fitBets } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { style: 'gamble' },
    normal: { style: 'spread' },
    strong: { style: 'goal' },
    random: { style: 'random' }  // でたらめに賭ける（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const units = (value) => Math.floor(value / MIN_BET) * MIN_BET;
const pick = (list, random) => list[Math.floor(random() * list.length)];
const clampBet = (amount, chips) => Math.max(MIN_BET, Math.min(units(chips), units(amount)));

// 場所の候補（種類ごと）
const SIDES = [['red', 'black'], ['even', 'odd'], ['low', 'high']];
const DOZENS = ['doz:1', 'doz:2', 'doz:3'];
const COLUMNS = ['col:1', 'col:2', 'col:3'];
const KEYS_BY_KIND = {
    'even-money': FIXED_KEYS,
    dozen: DOZENS,
    column: COLUMNS,
    line: Array.from({ length: 11 }, (_, i) => `l:${1 + i * 3}`),
    corner: Array.from({ length: 33 }, (_, i) => i + 1).filter(n => n % 3 !== 0 && n <= 32).map(n => `c:${n}`),
    street: Array.from({ length: 12 }, (_, i) => `t:${1 + i * 3}`),
    split: [],
    straight: Array.from({ length: 37 }, (_, i) => `n:${i}`)
};
// 縦・横に隣り合う2つ（0 との組も）
for (let a = 1; a <= 33; a++) KEYS_BY_KIND.split.push(`s:${a}-${a + 3}`);
for (let a = 1; a <= 35; a++) if (a % 3 !== 0) KEYS_BY_KIND.split.push(`s:${a}-${a + 1}`);
KEYS_BY_KIND.split.push('s:0-1', 's:0-2', 's:0-3');
// 当たりやすい順（払いが小さい順）
const KIND_ORDER = ['even-money', 'dozen', 'column', 'line', 'corner', 'street', 'split', 'straight'];

// ---- 賭け方 ----

// やさしい：数字を1〜2つに、持ち点のほとんどを賭ける
function gamble(me, random) {
    const chips = units(me.chips);
    if (random() < 0.12) return fitBets([{ key: pick(SIDES.flat(), random), amount: clampBet(chips * 0.08, chips) }], chips);
    const count = random() < 0.6 ? 1 : 2;
    const keys = [];
    while (keys.length < count) {
        const key = pick(KEYS_BY_KIND.straight, random);
        if (!keys.includes(key)) keys.push(key);
    }
    const each = clampBet(chips * (0.6 + 0.4 * random()) / count, chips);
    return fitBets(keys.map(key => ({ key, amount: each })), chips);
}

// 外側の賭けを2〜3か所。同じ組の両側（赤と黒など）は選ばない
function outsideSpread(me, random, ratio = 0.1) {
    const chips = units(me.chips);
    const budget = clampBet(chips * ratio, chips);
    const count = random() < 0.4 ? 3 : 2;
    const groups = ['sides', 'dozen', 'column', 'sides', 'sides'];
    // 組の順を、乱数でかき混ぜる
    for (let i = groups.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [groups[i], groups[j]] = [groups[j], groups[i]];
    }
    const keys = [];
    const usedSides = new Set();
    for (const group of groups) {
        if (keys.length >= count) break;
        if (group === 'sides') {
            const index = Math.floor(random() * SIDES.length);
            if (usedSides.has(index)) continue;
            usedSides.add(index);
            keys.push(pick(SIDES[index], random));
        } else if (!keys.some(k => (group === 'dozen' ? k.startsWith('doz:') : k.startsWith('col:')))) {
            keys.push(pick(group === 'dozen' ? DOZENS : COLUMNS, random));
        }
    }
    const each = clampBet(budget / keys.length, chips);
    return fitBets(keys.map(key => ({ key, amount: each })), chips);
}

// つよい：順位を見て、守る・追う
function goal(view, random, me) {
    const chips = units(me.chips);
    const rivals = view.players.filter(p => p.id !== me.id);
    if (rivals.length === 0) return outsideSpread(me, random, 0.05);
    const rivalTop = Math.max(...rivals.map(p => p.chips));
    const lead = me.chips - rivalTop;
    // 先頭なら、見送って守る（どの賭けも期待値は損なので）
    if (lead > 0) return [];
    const roundsLeft = view.rules.rounds > 0 ? view.rules.rounds - view.round + 1 : 99;
    if (roundsLeft <= 1) {
        // 最後のラウンド：追い越すのに要る増え分（同点は共有の勝ちなので、1つ上まで）を、いちばん当たりやすい賭けで狙う
        const need = Math.max(MIN_BET, -lead + MIN_BET);
        for (const kind of KIND_ORDER) {
            const key = pick(KEYS_BY_KIND[kind], random);
            const m = betMultiplier(key);
            const stake = Math.ceil(need / (m - 1) / MIN_BET) * MIN_BET;
            if (stake <= chips) return [{ key, amount: stake }];
        }
        return [{ key: pick(KEYS_BY_KIND.straight, random), amount: chips }];
    }
    // 途中：持ち点の15%ほどを、ダズン・コラム・外側に
    const key = pick([...DOZENS, ...COLUMNS, ...SIDES.flat()], random);
    return [{ key, amount: clampBet(chips * 0.15, chips) }];
}

// でたらめ：1〜3か所に、持ち点の3割まで
function randomBets(me, random) {
    const chips = units(me.chips);
    const count = 1 + Math.floor(random() * 3);
    const bets = Array.from({ length: count }, () => {
        const kind = pick(KIND_ORDER, random);
        return { key: pick(KEYS_BY_KIND[kind], random), amount: clampBet(chips * 0.3 * random(), chips) };
    });
    return fitBets(bets, chips);
}

const STYLES = { gamble, spread: (me, random) => outsideSpread(me, random), goal: (me, random, view) => goal(view, random, me), random: randomBets };

export function chooseBets(view, random, profile = PROFILES.normal) {
    const me = view.players[view.you];
    const style = profile.style ?? 'spread';
    const bets = style === 'goal' ? goal(view, random, me) : STYLES[style](me, random);
    return fitBets(bets, me.chips);
}

export function decide(view, random, profile = PROFILES.normal) {
    const { legal } = view;
    if (view.you === null || view.phase === 'end') return null;
    if (legal.bet) return { type: 'bet', bets: chooseBets(view, random, profile) };
    if (legal.next) return { type: 'next' };
    return null;
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile, t) {
    if (!game.needsAction(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command, t)) return true;
    const legal = game.legalFor(seat);
    if (legal.bet) return game.applyCommand(seat, { type: 'bet', bets: [] }, t);
    return game.applyCommand(seat, { type: 'next' }, t);
}

// ---- ヒント ----

// 賭け方のおすすめ（つよい CPU と同じ考え方。見えている持ち点と順位だけから決める。同じラウンドなら同じ答え）
export function suggestFromView(view) {
    if (view.you === null || view.phase === 'end') return null;
    const { legal } = view;
    if (legal.next) return { type: 'next' };
    if (!legal.bet) return null;
    const random = createRandom((view.round * 2654435761 + (view.you + 1) * 40503 + view.spins) >>> 0);
    return { type: 'bet', bets: chooseBets(view, random, PROFILES.strong) };
}

// ヒントの説明（どうしてその賭けか）
export function hintText(view, command) {
    if (command.type !== 'bet') return '';
    if (command.bets.length === 0) return view.players.length > 1 ? '先頭なので、見送りが安全です（どの賭けも、長い目では少し損）' : '見送ってもかまいません';
    const rivals = view.players.filter(p => p.id !== view.you);
    const roundsLeft = view.rules.rounds > 0 ? view.rules.rounds - view.round + 1 : 99;
    if (rivals.length > 0 && roundsLeft <= 1) {
        return '最後のラウンド：追い越すのに要る額を、いちばん当たりやすい賭けで狙います';
    }
    return '外側の賭けで、持ち点の一部だけを賭けるのがおすすめです。どの賭けも、当たる確率と払いは釣り合っています';
}

export function suggest(game, seat) {
    if (!game.needsAction(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logs.length, events: false }));
}
