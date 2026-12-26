/**
 * しばり勝ち：ジムの相手ごとに、編成のしばりを1つ。守らなくても挑める。守って勝つと印が残る
 * 判定は、対戦を始めたときに送った編成で行う（記録の手の列にあるので、続きからでも同じ）
 */

import { SPECIES, MOVES, TYPES, statsOf } from './data.js';
import { GYMS } from './gym.js';
import { loadJson, saveJson } from './safe-storage.js';

export const BIND_WINS_KEY = 'pokemon-battle.gym-bind-wins';
export const BIND_SPEED = 100;
export const BIND_RANGE = 2;

// 守れていないポケモンを、理由つきで返す。pick(1匹) は、引っかかるものの名前の列
const each = (pick) => (team) => team.map((t, slot) => ({ slot, id: t.id, why: pick(t) })).filter(x => x.why.length);
const noTypes = (...types) => each(t => SPECIES[t.id].types.filter(x => types.includes(x)).map(x => `${TYPES[x].name}タイプ`));
const noMoves = (test) => each(t => t.moves.filter(m => test(MOVES[m])).map(m => MOVES[m].name));

export const BINDS = {
    g1: { text: 'ほのおタイプを入れない', broken: noTypes('fire') },
    g2: { text: '持ち物を持たせない', broken: each(t => (t.item ? ['持ち物'] : [])) },
    g3: { text: 'みず・くさタイプを入れない', broken: noTypes('water', 'grass') },
    g4: { text: 'じめん・でんきタイプを入れない', broken: noTypes('ground', 'electric') },
    g5: { text: `射程${BIND_RANGE + 1}以上の技を入れない`, broken: noMoves(m => m.range > BIND_RANGE) },
    g6: { text: 'でんき・くさタイプを入れない', broken: noTypes('electric', 'grass') },
    g7: { text: '回復の技と「まもる」を入れない', broken: noMoves(m => !!(m.heal || m.protect)) },
    g8: { text: '能力を上げる技を入れない', broken: noMoves(m => !!m.boost) },
    e1: { text: 'どく・はがね・ほのおタイプを入れない', broken: noTypes('poison', 'steel', 'fire') },
    e2: { text: 'こおり・ドラゴン・フェアリーの攻撃技を入れない', broken: noMoves(m => m.cat !== 'st' && ['ice', 'dragon', 'fairy'].includes(m.type)) },
    e3: { text: `素早さ${BIND_SPEED}を超えるポケモンを入れない`, broken: each(t => (statsOf(t.id).spe > BIND_SPEED ? [`素早さ${statsOf(t.id).spe}`] : [])) },
    e4: { text: 'ほのお・かくとう・じめんの攻撃技を入れない', broken: noMoves(m => m.cat !== 'st' && ['fire', 'fighting', 'ground'].includes(m.type)) },
    champion: { text: '6匹のタイプを、1つも重ねない', broken: (team) => {
        const seen = new Set();
        return each(t => SPECIES[t.id].types.filter(x => seen.has(x) || !seen.add(x)).map(x => `${TYPES[x].name}タイプが重なる`))(team);
    } }
};

export const brokenBind = (gym, team) => BINDS[gym].broken(team);

// 勝った対戦の記録で、しばりを守っていたか
export function keptBind(gym, commands) {
    const sent = commands.find(c => c.seat === 0 && c.command?.type === 'team');
    return !!sent && !!BINDS[gym] && brokenBind(gym, sent.command.team).length === 0;
}

// しばり勝ちの印が付いた相手の id の列。壊れた値・いない id は、ないものとして読む
export function loadBindWins() {
    const done = loadJson(BIND_WINS_KEY, null)?.done;
    return Array.isArray(done) ? GYMS.filter(g => done.includes(g.id)).map(g => g.id) : [];
}

export function saveBindWin(gym) {
    const done = loadBindWins();
    if (!done.includes(gym)) saveJson(BIND_WINS_KEY, { v: 1, done: [...done, gym] });
}
