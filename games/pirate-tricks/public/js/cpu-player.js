/**
 * CPU とヒント。その席のビューだけから決める（ほかの人の手札と宣言前の数は見ない）
 */

import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { DECK, TRUMP, isNumber, suitOf, numberOf, kindOf, legalCards, winnerIndex } from './game.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

// つよいの見積もりの係数（CPU だけの対局で、宣言と取れた回数のずれが小さくなる値）
export const TUNING = { power: 1.7, willing: 0.65 };

// 人の席が残っていても、CPU の席だけを返す
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

const unseenOf = (view) => {
    const seen = new Set([...view.hand, ...view.played]);
    return DECK.filter(c => !seen.has(c));
};
const asPlay = (card, seat = 0) => (card === 'T' ? { seat, card, as: 'pirate' } : { seat, card });

// 自分が最初に出したとして、相手1枚に勝てる割合
function leadStrength(card, unseen) {
    const me = asPlay(card);
    if (kindOf(me) === 'escape') return 0;
    let beaten = 0;
    for (const other of unseen) {
        if (winnerIndex([me, asPlay(other, 1)]) !== 1) continue;
        // 色の札が黒旗に負けるのは、相手がその色を持たないときだけ
        beaten += isNumber(card) && suitOf(card) !== TRUMP && isNumber(other) && suitOf(other) === TRUMP ? 0.4 : 1;
    }
    return 1 - beaten / unseen.length;
}

export function estimateTricks(view) {
    const unseen = unseenOf(view);
    const exponent = (view.players.length - 1) * TUNING.power * (1 + 0.12 * Math.min(6, view.round - 1));
    return view.hand.reduce((sum, c) => sum + Math.pow(leadStrength(c, unseen), exponent), 0);
}

function roughTricks(view, random) {
    let sum = 0;
    for (const card of view.hand) {
        if (card === 'K') sum += 0.9;
        else if (card[0] === 'P') sum += 0.8;
        else if (card[0] === 'M' || card === 'T') sum += 0.5;
        else if (isNumber(card) && suitOf(card) === TRUMP) sum += numberOf(card) >= 9 ? 0.6 : 0.2;
        else if (isNumber(card) && numberOf(card) >= 13) sum += 0.4;
    }
    return sum + (random() - 0.5) * 1.6;
}

const options = (view) => view.legal.flatMap(card => (card === 'T'
    ? [{ type: 'play', card, as: 'pirate' }, { type: 'play', card, as: 'escape' }]
    : [{ type: 'play', card }]));

function decideBid(view, level, random) {
    let guess;
    if (level === 'easy') guess = random() * random() * (view.round + 1);
    else if (level === 'normal') guess = roughTricks(view, random);
    else guess = estimateTricks(view);
    return { type: 'bid', value: Math.max(0, Math.min(view.round, Math.round(guess))) };
}

function decidePlay(view, level, random) {
    const list = options(view);
    const anyOf = (items) => items[Math.floor(random() * items.length)];
    if (level === 'easy' || (level === 'normal' && random() < 0.2)) return anyOf(list);
    const seat = view.you;
    const need = view.bids[seat] - view.won[seat];
    const unseen = unseenOf(view);
    const later = view.players.length - view.trick.length - 1;
    const scored = list.map(command => {
        const me = { seat, card: command.card, as: command.as };
        const plays = [...view.trick, me];
        const mine = plays.length - 1;
        const winsNow = winnerIndex(plays) === mine;
        let hold = winsNow ? 1 : 0;
        if (winsNow && later > 0 && level === 'strong') {
            const beaters = unseen.filter(u => winnerIndex([...plays, asPlay(u, -1)]) === plays.length).length;
            const has = 1 - Math.pow(1 - beaters / unseen.length, view.hand.length);
            hold = Math.pow(1 - has * TUNING.willing, later);
        }
        const power = kindOf(me) === 'escape' ? 0 : leadStrength(command.card, unseen) + (isNumber(command.card) ? numberOf(command.card) / 1000 : 0);
        return { command, hold, power };
    });
    const weakest = (items) => items.reduce((a, b) => (b.power < a.power ? b : a));
    const strongest = (items) => items.reduce((a, b) => (b.power > a.power ? b : a));
    if (need > 0) {
        const best = Math.max(...scored.map(s => s.hold));
        const urgent = need >= view.hand.length;
        if (best > 0 && (urgent || level === 'normal' || best >= 0.45)) {
            const good = scored.filter(s => s.hold >= (urgent ? best : Math.min(best, 0.6)));
            return weakest(good).command;
        }
        return weakest(scored).command;
    }
    // もう取りたくない：負ける札のうち、いちばん危ない（強い）札を捨てる
    const losing = scored.filter(s => s.hold === 0);
    if (losing.length) return (level === 'strong' ? strongest(losing) : weakest(losing)).command;
    const low = Math.min(...scored.map(s => s.hold));
    return strongest(scored.filter(s => s.hold === low)).command;
}

export function decide(view, level, random) {
    return view.phase === 'bid' ? decideBid(view, level, random) : decidePlay(view, level, random);
}

const cpuRandom = (game, seat) => createRandom(hashSeed(`${game.options.seed}:${seat}:${game.commands.length}`));

export function chooseCpuCommand(game, seat, level) {
    return decide(createGameView(game, seat), normalizeLevel(level), cpuRandom(game, seat));
}

export function runCpuStep(game, seat, level) {
    if (game.applyCommand(seat, chooseCpuCommand(game, seat, level))) return true;
    // 通らなければ、打てる手を順に試して必ず進める
    const view = createGameView(game, seat);
    const fallback = view.phase === 'bid' ? [{ type: 'bid', value: 0 }] : options(view);
    return fallback.some(command => game.applyCommand(seat, command));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, 'strong');
}
