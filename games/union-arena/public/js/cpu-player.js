// CPU とヒント。見えてよい情報（自分の席のビュー）だけで手を選ぶ
import { legalActions, bpOf, keywordsOf, energyOf } from './game.js';
import { createRandom, hashSeed } from './random.js';
import { createNormalizeLevel, CPU_LEVEL_LABELS } from './cpu-levels.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

const pickRandom = (list, random) => list[Math.floor(random() * list.length)];

export function chooseAction(view, cards, level = 'normal', hidden = 0) {
    const seat = view.you;
    const state = { ...view, cards };
    const list = legalActions(state, seat);
    if (list.length === 0) return null;
    const random = createRandom(hashSeed(`${view.steps}.${seat}.${hidden}`));
    if (level === 'easy') {
        const active = list.filter((action) => action.type !== 'next');
        return active.length && random() < 0.7 ? pickRandom(active, random) : pickRandom(list, random);
    }
    const strong = level === 'strong';
    const me = view.players[seat];
    const foe = view.players[1 - seat];
    const info = (card) => cards[card.id];
    const looked = view.pending?.cards ?? [];
    const byUid = (uid) => [...me.hand, ...me.front, ...me.energy, ...foe.front, ...foe.energy, ...looked, ...me.outside].find((card) => card.uid === uid);
    const bp = (card) => (card.under ? bpOf(state, card) : info(card).bp ?? 0);
    const keywords = (card) => (card.under ? keywordsOf(state, card) : info(card).keywords ?? {});
    const value = (card) => bp(card) / 1000 + (info(card).need ?? 0) * 1.5 + (info(card).energy ?? 0)
        + (info(card).keywords?.impact ?? 0);
    const totalValue = (uids) => uids.reduce((sum, uid) => sum + value(byUid(uid)), 0);
    const energy = Object.values(energyOf(state, seat)).reduce((sum, n) => sum + n, 0);
    const free = me.ap - me.apRested;
    const myCharacters = [...me.front, ...me.energy].filter((card) => info(card).type === 'character');
    const hasAlly = (name) => myCharacters.some((card) => info(card).name === name);
    const foeWithin = (step) => {
        const limit = step.maxBp === 'allyMax' || step.maxBp === 'otherAllyMax' ? Math.max(-1, ...myCharacters.map(bp)) : step.maxBp ?? Infinity;
        return foe.front.filter((card) => bp(card) <= limit);
    };
    // 効果の手順を、今使ったときの値打ちに直す
    const stepsValue = (steps, spent = 0) => (steps ?? []).reduce((sum, step) => {
        if (step.if && !hasAlly(step.if.ally)) return sum;
        if (step.op === 'retire' || step.op === 'bounce') return sum + Math.max(0, ...foeWithin(step).map((card) => 2 + value(card)));
        if (step.op === 'readyAp') return sum + (me.hand.length > 1 ? Math.min(step.n, me.apRested + spent) * 2 : 0);
        if (step.op === 'draw') return sum + step.n;
        if (step.op === 'look') return sum + 1.5;
        if (step.op === 'recover') return sum + (me.outside.length ? 1.5 : 0);
        if (step.op === 'boost' && step.side === 'foe') return sum + (foe.front.length ? 1.5 : 0);
        if (step.op === 'boost') return sum + (me.front.some((card) => !card.rested) ? 1.5 : 0);
        if (step.op === 'boostAll') return sum + me.front.filter((card) => !card.rested).length * 0.7;
        if (step.op === 'returnAlly') return sum + (myCharacters.some((card) => (info(card).need ?? 0) <= step.maxNeed) ? -1 : -20);
        return sum;
    }, 0);
    const wanted = Math.max(0, ...me.hand.map((card) => info(card).need ?? 0));

    const score = (action) => {
        const { pending } = view;
        if (pending) {
            if (pending.kind === 'mulligan') {
                const early = me.hand.filter((card) => !info(card).need && info(card).type !== 'event').length;
                return action.redraw === early < 2 ? 1 : 0;
            }
            if (pending.kind === 'block') {
                const attacker = foe.front.find((card) => card.uid === view.attack.uid);
                const damage = keywords(attacker).damage ?? 1;
                if (action.uid === undefined) return 0;
                const blocker = byUid(action.uid);
                // 低い BP のアタックは、ブロックしても失うものがない
                if (bp(blocker) > bp(attacker)) return 10 - bp(blocker) / 10000;
                if (me.life.length <= damage) return 5 - value(blocker) / 100;
                if (!strong) return -1;
                return !keywords(attacker).impact && me.life.length <= 3 && value(blocker) < 3 ? 1 : -1;
            }
            if (pending.kind === 'target') {
                if (action.skip) return 0;
                const card = byUid(action.uid);
                const { step } = pending;
                if (step.op === 'returnAlly') return 20 - value(card);
                if (step.op === 'boost' && step.side === 'foe') return 1 + value(card) + (bp(card) + step.bp <= 0 ? 20 : 0);
                if (step.op === 'boost') return 1 + value(card) + (me.front.includes(card) ? 10 : 0) + (card.rested ? 0 : 10);
                return 1 + value(card);
            }
            if (pending.kind === 'look') return totalValue(action.picks) + action.picks.length;
            if (pending.kind === 'peek') return action.bottom === (info(looked[0]).need ?? 0) > energy + 1 ? 1 : 0;
            if (pending.kind === 'drop' || pending.kind === 'discard') return -totalValue(action.picks);
            if (pending.kind === 'trigger') {
                if (!action.use) return 0;
                if (action.raidOn !== undefined) return 3 + (action.toFront ? 1 : 0);
                const chosen = action.target === undefined ? null : byUid(action.target);
                // アクティブにするのは、次のアタックをブロックできるフロントのレストの札から
                return 1 + (action.zone === 'front' ? 0.5 : 0) + (chosen && !action.zone ? (me.front.includes(chosen) ? 5 : 0) + (chosen.rested ? 5 : 0) + value(chosen) / 10 : 0);
            }
            return random();
        }
        if (action.type === 'next') return 0;
        if (action.type === 'extraDraw') return me.hand.length <= (strong ? 4 : 2) && me.ap >= 2 ? 5 : -1;
        if (action.type === 'move') {
            const moved = action.uids.map(byUid);
            if (moved.some((card) => me.front.includes(card))) return -1;
            const left = energy - moved.reduce((sum, card) => sum + (info(card).energy ?? 0), 0);
            // つよいは、手札を出すのに要るエナジーを残す
            if (strong && left < Math.min(wanted, 3)) return -1;
            return moved.length + moved.reduce((sum, card) => sum + bp(card), 0) / 10000;
        }
        if (action.type === 'play') {
            const card = byUid(action.uid);
            const kind = info(card).type;
            const data = info(card);
            if (kind === 'event') {
                const gain = stepsValue(data.effect, data.ap ?? 1) - (data.ap ?? 1);
                return gain > 0 ? 3 + gain : -3;
            }
            const bonus = stepsValue(data.onPlay);
            if (action.raidOn !== undefined) return 20 + value(card) + bonus + (action.toFront ? 2 : 0);
            if (bonus < -5) return -3;
            const short = energy < (strong ? Math.max(3, wanted) : wanted);
            const fits = action.zone === 'energy' ? (kind === 'field' || short ? 6 : 1) : (strong && short ? 2 : 4);
            if (action.replace !== undefined) {
                const gain = value(card) - value(byUid(action.replace));
                return strong && gain + bonus > 2 ? gain + bonus : -3;
            }
            return fits + value(card) / (strong ? 2 : 20) + (strong ? bonus : bonus / 4);
        }
        if (action.type === 'activate') {
            const { steps } = info(byUid(action.uid)).main;
            const plus = steps.find((step) => step.op === 'selfEnergy')?.n;
            // 退場と引き換えのエナジーは、それで重い札を出せるときだけ使う
            if (plus) return me.hand.some((card) => info(card).need > energy && info(card).need <= energy + plus && (info(card).ap ?? 1) <= free && value(card) > 8) ? 9 : -3;
            return stepsValue(steps) > 0 ? 0.8 : -3;
        }
        // アタックした側は退場しないので、できるだけ攻撃する。つよいは弱いほうから
        const card = byUid(action.uid);
        if (action.target !== undefined) {
            const target = byUid(action.target);
            return bp(card) >= bp(target) ? (strong && foe.life.length > 2 ? 3 + value(target) : 0.5) : -1;
        }
        return strong ? 2 - bp(card) / 100000 : 1 + random();
    };

    let best = null;
    let top = -Infinity;
    for (const action of list) {
        const points = score(action) + random() * (strong ? 0.001 : 1.5);
        if (points > top) [best, top] = [action, points];
    }
    return best;
}

// 対局（Match）の、その席の手。打てなければ null
export function suggest(match, seat, level = 'strong') {
    if (match.actor() !== seat) return null;
    return chooseAction(match.view(seat), match.data.cards, level);
}
