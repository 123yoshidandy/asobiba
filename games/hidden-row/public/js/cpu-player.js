/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、game.observe(seat) の情報だけ（自分の札・表の札・色と並び・はずれた数・引いた札）。相手の伏せた数と山の中身は見ない
 * - ゲームの乱数は使わない。迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：色と並びからありえる数を、でたらめに言う。始めたばかりの人のように怖がりで、当たってもほとんど続けない
 * - ふつう：左右の表の札から、ありえる数の少ない札を選ぶ
 * - つよい：全部の伏せ札の「ありえる並べ方」を数えて、札ごとの確率を正確に出し、いちばん当たりやすい札を言う。確率が低ければ止める
 * - ヒント：つよいと同じ
 */

import { TILE_COUNT, colorOf, valueOf } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = { easy: { kind: 'easy' }, normal: { kind: 'normal' }, strong: { kind: 'strong' }, hint: { kind: 'strong' } };
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

// 続けて当てる、確率の下限（引いた札があるときと、ないとき）
const KEEP_GOING = 0.55;
const KEEP_GOING_EMPTY = 0.45;
// やさしいが、当てたあと続ける割合
const EASY_KEEP_GOING = 0.08;

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// ---- 推理 ----

// 見えている札の id
function knownIds(obs) {
    const known = new Set();
    obs.players.forEach(p => p.row.forEach(t => { if (t.id !== null) known.add(t.id); }));
    if (obs.drawn && obs.drawn.id !== null) known.add(obs.drawn.id);
    return known;
}

// 席ごとの伏せ札と、左右の見えている札から、ありえる id の一覧（domain）
export function hiddenSlots(obs) {
    const known = knownIds(obs);
    return obs.players.map(p => {
        const slots = [];
        p.row.forEach((tile, index) => {
            if (tile.id !== null) return;
            let low = -1;
            let high = TILE_COUNT;
            for (let i = index - 1; i >= 0; i--) if (p.row[i].id !== null) { low = p.row[i].id; break; }
            for (let i = index + 1; i < p.row.length; i++) if (p.row[i].id !== null) { high = p.row[i].id; break; }
            const domain = [];
            for (let id = low + 1; id < high; id++) {
                if (colorOf(id) === tile.color && !known.has(id) && !tile.not.includes(valueOf(id))) domain.push(id);
            }
            slots.push({ seat: p.id, index, domain });
        });
        return slots;
    }).filter(slots => slots.length > 0);
}

// 伏せ札ごとの確率（添字は id）。列は左から小さい順、札は重ならない。ありえる並べ方をすべて同じ重みで数える（小さい id から順の動的計画法）
export function probabilities(rows) {
    const radix = [];
    let size = 1;
    rows.forEach(row => { radix.push(size); size *= row.length + 1; });
    const filled = (state, r) => Math.floor(state / radix[r]) % (rows[r].length + 1);
    const allowed = rows.map(row => row.map(slot => new Set(slot.domain)));
    // 次に埋められる列
    const moves = (state, id) => {
        const list = [];
        for (let r = 0; r < rows.length; r++) {
            const k = filled(state, r);
            if (k < rows[r].length && allowed[r][k].has(id)) list.push({ r, k, next: state + radix[r] });
        }
        return list;
    };
    const forward = Array.from({ length: TILE_COUNT + 1 }, () => new Float64Array(size));
    const backward = Array.from({ length: TILE_COUNT + 1 }, () => new Float64Array(size));
    forward[0][0] = 1;
    for (let id = 0; id < TILE_COUNT; id++) {
        for (let s = 0; s < size; s++) {
            const ways = forward[id][s];
            if (ways === 0) continue;
            forward[id + 1][s] += ways;
            for (const move of moves(s, id)) forward[id + 1][move.next] += ways;
        }
    }
    backward[TILE_COUNT][size - 1] = 1;
    for (let id = TILE_COUNT - 1; id >= 0; id--) {
        for (let s = 0; s < size; s++) {
            let ways = backward[id + 1][s];
            for (const move of moves(s, id)) ways += backward[id + 1][move.next];
            backward[id][s] = ways;
        }
    }
    const total = backward[0][0];
    const result = rows.map(row => row.map(slot => ({ ...slot, p: new Float64Array(TILE_COUNT) })));
    if (total === 0) return result;
    for (let id = 0; id < TILE_COUNT; id++) {
        for (let s = 0; s < size; s++) {
            if (forward[id][s] === 0) continue;
            for (const move of moves(s, id)) result[move.r][move.k].p[id] += forward[id][s] * backward[id + 1][move.next] / total;
        }
    }
    return result;
}

// ---- 手を選ぶ ----

// 相手の伏せ札の候補：{ target, index, value, p }
function candidates(obs, profile, random) {
    const rows = hiddenSlots(obs);
    const solved = profile.kind === 'strong' ? probabilities(rows) : rows;
    const list = [];
    for (const slot of solved.flat()) {
        if (slot.seat === obs.seat || slot.domain.length === 0) continue;
        let id;
        let p;
        if (profile.kind === 'strong') {
            id = slot.domain.reduce((best, d) => (slot.p[d] > slot.p[best] ? d : best), slot.domain[0]);
            p = slot.p[id];
        } else {
            id = pickOne(slot.domain, random);
            p = 1 / slot.domain.length;
        }
        const left = obs.players[slot.seat].row.filter(t => !t.open).length;
        list.push({ target: slot.seat, index: slot.index, value: valueOf(id), p, left });
    }
    return list;
}

function bestGuess(list, profile, random) {
    if (profile.kind === 'easy') return pickOne(list, random);
    // いちばん当たりやすい札。同じなら、伏せ札の少ない（あと少しで脱落する）相手
    const score = (c) => c.p + 0.02 / c.left + (profile.kind === 'normal' ? random() * 0.01 : random() * 0.0001);
    let best = null;
    for (const c of list) {
        const s = score(c);
        if (!best || s > best.s) best = { c, s };
    }
    return best.c;
}

// 表にする札：つよいは、表にしても、ほかの伏せ札が読まれにくいものを選ぶ
function chooseReveal(obs, profile, random) {
    const own = obs.players[obs.seat].row;
    const hidden = own.map((t, index) => ({ t, index })).filter(({ t }) => !t.open);
    if (profile.kind !== 'strong') return pickOne(hidden, random).index;
    let best = null;
    for (const { index } of hidden) {
        // 相手から見た様子（自分の伏せ札の数は分からない）
        const publicObs = {
            ...obs, seat: null, drawn: null,
            players: obs.players.map(p => ({ ...p, row: p.row.map((t, i) => (p.id === obs.seat && i === index ? { ...t, open: true } : { ...t, id: t.open ? t.id : null })) }))
        };
        const rows = probabilities(hiddenSlots(publicObs));
        const risk = Math.max(0, ...rows.flat().filter(s => s.seat === obs.seat).map(s => Math.max(...s.p)));
        if (!best || risk < best.risk) best = { index, risk };
    }
    return best.index;
}

// 見える情報（obs）から、手を決める
export function decide(obs, profile, random) {
    if (obs.phase === 'penalty') return { type: 'reveal', index: chooseReveal(obs, profile, random) };
    const list = candidates(obs, profile, random);
    const best = bestGuess(list, profile, random);
    if (obs.phase === 'decide') {
        const limit = obs.drawn ? KEEP_GOING : KEEP_GOING_EMPTY;
        const go = profile.kind === 'easy' ? random() < EASY_KEEP_GOING : best.p >= (profile.kind === 'normal' ? 0.3 : limit);
        if (!go) return { type: 'stop' };
    }
    return { type: 'guess', target: best.target, index: best.index, value: best.value };
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return decide(game.observe(seat), profile, cpuRandom(game, seat));
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal, { at = null } = {}) {
    const command = choose(game, seat, profile);
    if (!command) return false;
    return game.applyCommand(seat, { ...command, at });
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
