/**
 * CPU とヒント。その席のビュー（自分の手札・見せてもらった札・公開の出来事）だけを使う
 *   やさしい：自分の手札と見せてもらった札だけを覚え、尋ねる中身はでたらめ
 *   ふつう  ：「持っていない」も覚え、まだ分からない札を選んで尋ねる
 *   つよい  ：「だれかが1枚見せた」や手札の枚数からも消し込み、置き方の見本を作って、いちばん分かることが多い尋ね方を選ぶ
 * 答えるのは、3つとも決まったときだけ
 */

import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { ROOM_BASE, cardsOfKind, movesFrom } from './cards.js';
import { createGameView } from './game-view.js';
import { knowledge, holder, envelopeCandidates, findWorld } from './deduce.js';

export const LEVELS = CPU_LEVELS;
export const normalizeLevel = createNormalizeLevel();

const KNOWLEDGE = { easy: 'own', normal: 'facts', strong: 'full' };
const SAMPLES = 90;

// CPU の迷いの乱数。見えている局面から作る（ルールの乱数は使わない）
function cpuRandom(view) {
    let hash = 2166136261;
    for (const ch of `${view.you}:${view.turnNo}:${view.phase}:${view.events.length}:${view.hand.join(',')}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    return createRandom(hash >>> 0);
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

// 3種類とも、答えになりうる札が1枚なら、その3枚
function answerOf(state) {
    const lists = [0, 1, 2].map(kind => envelopeCandidates(state, kind));
    return lists.every(list => list.length === 1) ? lists.map(list => list[0]) : null;
}

const accuseCommand = ([suspect, tool, room]) => ({ type: 'accuse', suspect, tool, room: room - ROOM_BASE });

// ふつうの尋ね方：まだ決まらない札を選ぶ。その場所へ動けなければ、近づける部屋へ
function plainAsk(view, state, random) {
    const candidates = (kind) => {
        const open = envelopeCandidates(state, kind);
        const unknown = open.filter(card => holder(state, card) === null);
        return unknown.length ? unknown : open;
    };
    const rooms = candidates(2).map(card => card - ROOM_BASE);
    let moves = view.moves.filter(room => rooms.includes(room));
    if (!moves.length) moves = view.moves.filter(room => movesFrom(room).some(next => rooms.includes(next)));
    return { type: 'ask', room: pick(moves.length ? moves : view.moves, random), suspect: pick(candidates(0), random), tool: pick(candidates(1), random) };
}

// つよい尋ね方：手がかりに合う置き方の見本を作り、返事で答えの候補がいちばん分かれる組を選ぶ
function bestAsk(view, state, random) {
    const worlds = [];
    for (let i = 0; i < SAMPLES * 2 && worlds.length < SAMPLES; i++) {
        const world = findWorld(state, null, random);
        if (world) worlds.push(world);
    }
    if (worlds.length < 8) return plainAsk(view, state, random);
    const n = view.players.length;
    const envelopes = worlds.map(world => [0, 1, 2].map(kind => cardsOfKind(kind).find(card => world[card] === n)).join(','));
    const entropy = (groups, total) => -groups.reduce((sum, c) => sum + (c / total) * Math.log2(c / total), 0);
    const rest = (indexes) => {
        const counts = new Map();
        indexes.forEach(i => counts.set(envelopes[i], (counts.get(envelopes[i]) ?? 0) + 1));
        return entropy([...counts.values()], indexes.length);
    };
    let best = null;
    for (const room of view.moves) {
        const near = movesFrom(room).filter(next => state.can[ROOM_BASE + next][n]).length;
        for (const suspect of cardsOfKind(0)) {
            for (const tool of cardsOfKind(1)) {
                const cards = [suspect, tool, ROOM_BASE + room];
                const outcomes = new Map();
                worlds.forEach((world, i) => {
                    let key = 'none';
                    for (let step = 1; step < n; step++) {
                        const seat = (view.you + step) % n;
                        const held = cards.filter(card => world[card] === seat);
                        if (held.length) {
                            key = `${seat}:${held[i % held.length]}`;
                            break;
                        }
                    }
                    if (!outcomes.has(key)) outcomes.set(key, []);
                    outcomes.get(key).push(i);
                });
                let expected = 0;
                for (const list of outcomes.values()) expected += (list.length / worlds.length) * rest(list);
                // 答えが同じくらいしか減らないなら、返事の分かれ方が多い組と、次に動きやすい部屋を選ぶ
                const score = -expected + 0.15 * entropy([...outcomes.values()].map(l => l.length), worlds.length) + 0.01 * near + 0.001 * random();
                if (!best || score > best.score) best = { score, command: { type: 'ask', room, suspect, tool } };
            }
        }
    }
    return best.command;
}

// 見せる札：同じ相手にもう見せた札を優先する（相手に新しいことを教えない）
function chooseCard(view, level, random) {
    if (level === 'easy' || view.showable.length === 1) return pick(view.showable, random);
    const asker = view.events.at(-1).seat;
    const shown = view.events.filter(e => e.t === 'ask' && e.shower === view.you && e.card !== null);
    const again = view.showable.filter(card => shown.some(e => e.card === card && e.seat === asker));
    if (again.length) return again[0];
    if (level === 'strong') {
        const times = (card) => shown.filter(e => e.card === card).length;
        const top = Math.max(...view.showable.map(times));
        return pick(view.showable.filter(card => times(card) === top), random);
    }
    return pick(view.showable, random);
}

export function decide(view, level = 'normal') {
    const lv = normalizeLevel(level);
    if (!view.myTurn) return null;
    const random = cpuRandom(view);
    if (view.phase === 'show') return { type: 'show', card: chooseCard(view, lv, random) };
    const state = knowledge(view, KNOWLEDGE[lv]);
    if (lv !== 'strong') {
        // 消し込みの少ない強さは、決まった札からの絞り込みをここで行う
        for (let kind = 0; kind < 3; kind++) {
            const cards = cardsOfKind(kind);
            const nobody = cards.filter(card => !state.can[card].slice(0, state.n).some(Boolean));
            if (nobody.length === 1) cards.forEach(card => { if (card !== nobody[0]) state.can[card][state.env] = false; });
            cards.forEach(card => { const at = holder(state, card); if (at !== null && at !== state.env) state.can[card][state.env] = false; });
        }
    }
    const answer = answerOf(state);
    if (answer) return accuseCommand(answer);
    if (view.phase === 'after') return { type: 'end' };
    if (lv === 'easy' && random() < 0.6) {
        return { type: 'ask', room: pick(view.moves, random), suspect: pick(cardsOfKind(0), random), tool: pick(cardsOfKind(1), random) };
    }
    return lv === 'strong' ? bestAsk(view, state, random) : plainAsk(view, state, random);
}

// ヒント：つよいと同じ考え方。自分の番でなければ null
export function suggest(game, seat) {
    if (seat === null || seat === undefined || !game.actors().includes(seat)) return null;
    return decide(createGameView(game, seat), 'strong');
}

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export function runCpuStep(game, seat, level) {
    const command = decide(createGameView(game, seat), level);
    return command !== null && game.applyCommand(seat, command);
}
