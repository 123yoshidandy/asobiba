/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは、自分の手札と、場の札・決まり・手札の枚数だけ。相手の手札と山札は見ない
 * 迷いと想像の配り方は、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ。打てても3回に1回は降りる
 * - ふつう：使う札の少ない手を選ぶ
 * - つよい：見えない札を相手に何度も配り直し、すべての出し方を回の終わりまで何千回も試して、勝ちの多い手を選ぶ（search.js）
 * - ヒント：同じ考え方で、試す数を少なくしたもの
 */

import { DECK, colorOf, power, legalPlays } from './rules.js';
import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    // search：試し打ちの回数の合計・最初に全部の候補に使う割合・残す候補の数・
    // 読みの中の打ち方（場に出す札・決まりにする札の惜しさ、決まりを変えるのを後回しにする分、揺れ）
    strong: { kind: 'strong', search: { rollouts: 4000, first: 0.4, keepers: 4, keep: 0.4, rule: 1, turn: 0, noise: 150 } },
    hint: { kind: 'strong', nodes: 600 }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

const used = (play) => (play.palette === null ? 0 : 1) + (play.canvas === null ? 0 : 1);

// 使う札が少なく、弱い札で済む手
const cost = (play) => used(play) * 100 + (play.palette === null ? 0 : power(play.palette) * 0.4) + (play.canvas === null ? 0 : power(play.canvas));

function cheapest(plays, noise) {
    let best = null;
    for (const play of plays) {
        const value = cost(play) + (noise ? noise() * 30 : 0);
        if (!best || value < best.value) best = { play, value };
    }
    return best?.play ?? null;
}

// state = { hands, palettes（脱落は null）, rule }。手を当てる（null は降りる）
function apply(state, seat, play) {
    if (!play) {
        state.palettes[seat] = null;
        return;
    }
    if (play.palette !== null) state.palettes[seat] = [...state.palettes[seat], play.palette];
    if (play.canvas !== null) state.rule = colorOf(play.canvas);
    state.hands[seat] = state.hands[seat].filter(c => c !== play.palette && c !== play.canvas);
}

// 全員が「安い手」で打ったときの勝者
function playOut(state, from, random) {
    const count = state.palettes.length;
    let seat = from;
    for (;;) {
        const alive = state.palettes.filter(Boolean).length;
        if (alive === 1) return state.palettes.findIndex(Boolean);
        seat = (seat + 1) % count;
        if (!state.palettes[seat]) continue;
        const plays = state.hands[seat].length ? legalPlays(state.hands[seat], state.palettes, seat, state.rule) : [];
        apply(state, seat, cheapest(plays, random));
    }
}

function searchPlay(game, seat, plays, options) {
    const me = game.players[seat];
    const seen = new Set([...me.hand, ...game.players.flatMap(p => p.palette)]);
    if (game.canvasCard !== null) seen.add(game.canvasCard);
    const view = {
        seat, hand: me.hand, palettes: game.palettes(), rule: game.canvas,
        counts: game.players.map(p => p.hand.length), unseen: DECK.filter(c => !seen.has(c))
    };
    const candidates = [...plays].sort((a, b) => cost(a) - cost(b));
    if (candidates.length === 1) return candidates[0];
    return candidates[choose(view, candidates, cpuRandom(game, seat), options)];
}

// ヒントの読み
function strongPlay(game, seat, plays, budget) {
    const random = cpuRandom(game, seat);
    const me = game.players[seat];
    const seen = new Set([...me.hand, ...game.players.flatMap(p => p.palette)]);
    if (game.canvasCard !== null) seen.add(game.canvasCard);
    const unseen = DECK.filter(c => !seen.has(c));
    // 安い順に候補をしぼる
    const candidates = [...plays].sort((a, b) => cost(a) - cost(b)).slice(0, 16);
    const trials = Math.max(8, Math.floor(budget / candidates.length));
    const wins = candidates.map(() => 0);
    for (let t = 0; t < trials; t++) {
        const pool = shuffle([...unseen], random);
        const hands = game.players.map(p => (p.id === seat ? [...me.hand] : pool.splice(0, p.hand.length)));
        const seed = Math.floor(random() * 2 ** 32);
        candidates.forEach((play, i) => {
            const state = { hands: [...hands], palettes: game.palettes(), rule: game.canvas };
            apply(state, seat, play);
            if (playOut(state, seat, createRandom(seed)) === seat) wins[i]++;
        });
    }
    let best = 0;
    for (let i = 1; i < candidates.length; i++) if (wins[i] > wins[best]) best = i;
    return candidates[best];
}

function decide(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'roundEnd') return { type: 'next' };
    const plays = legalPlays(game.players[seat].hand, game.palettes(), seat, game.canvas);
    if (!plays.length) return { type: 'fold' };
    let play;
    if (profile.search) play = searchPlay(game, seat, plays, profile.search);
    else if (profile.kind === 'strong') play = strongPlay(game, seat, plays, profile.nodes);
    else if (profile.kind === 'normal') play = cheapest(plays, cpuRandom(game, seat));
    else {
        const random = cpuRandom(game, seat);
        if (random() < 0.33) return { type: 'fold' };
        play = plays[Math.floor(random() * plays.length)];
    }
    return { type: 'play', ...play };
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = decide(game, seat, profile);
    return command ? game.applyCommand(seat, command) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return decide(game, seat, PROFILES.hint);
}
