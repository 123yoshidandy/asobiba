/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。森林連合の支持者も、中身は連合だけ
 * - 遺跡の下のアイテムと山札の並びは見せない
 * - 自分が操作する番なら、取れる操作の一覧（legal）を入れる。画面はこれを見てボタンや光る場所を決める
 */

import { CARDS, CLEARINGS, MARQUISE_COST, MARQUISE_WARRIORS, MARQUISE_WOOD, SYMPATHY_COST } from './data.js';

export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const me = seat === null || seat === undefined ? null : seat;
    const actors = game.actors();
    const prompt = game.prompts[0] ?? null;
    const fs = game.fs;
    return {
        you: me,
        phase: game.phase,
        step: game.step,
        turn: game.turn,
        round: game.round,
        actors,
        over: game.isOver(),
        winners: [...game.winners],
        endReason: game.endReason,
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            faction: p.faction,
            score: p.score,
            handCount: p.hand.length,
            hand: p.id === me || game.isOver() ? [...p.hand] : null,
            effects: [...p.effects],
            crafted: [...p.crafted],
            dominance: p.dominance,
            coalition: p.coalition,
            supply: game.supply(p.faction)
        })),
        map: game.map.map((m, c) => ({
            id: c,
            warriors: { ...m.warriors },
            buildings: m.buildings.map(b => ({ ...b })),
            tokens: m.tokens.map(t => ({ ...t })),
            ruin: !!m.ruin,
            ruler: game.ruler(c),
            free: game.freeSlots(c),
            slots: CLEARINGS[c].slots
        })),
        marquise: fs.marquise ? {
            wood: game.tokenCount('marquise', 'wood'),
            built: { sawmill: game.buildingCount('marquise', 'sawmill'), workshop: game.buildingCount('marquise', 'workshop'), recruiter: game.buildingCount('marquise', 'recruiter') }
        } : null,
        eyrie: fs.eyrie ? {
            leader: fs.eyrie.leader,
            deposed: [...fs.eyrie.deposed],
            decree: structuredClone(fs.eyrie.decree),
            roosts: game.buildingCount('eyrie', 'roost')
        } : null,
        alliance: fs.alliance ? {
            supporterCount: fs.alliance.supporters.length,
            supporters: game.seatOf.alliance === me || game.isOver() ? [...fs.alliance.supporters] : null,
            officers: fs.alliance.officers,
            sympathy: game.tokenCount('alliance', 'sympathy'),
            bases: game.map.flatMap(m => m.buildings.filter(b => b.kind === 'base').map(b => b.suit))
        } : null,
        vagabond: fs.vagabond ? {
            character: fs.vagabond.character,
            items: fs.vagabond.items.map(i => ({ ...i })),
            clearing: fs.vagabond.clearing,
            forest: fs.vagabond.forest,
            relations: { ...fs.vagabond.relations },
            quests: [...fs.vagabond.quests],
            completed: [...fs.vagabond.completed],
            questDeckCount: fs.vagabond.questDeck.length
        } : null,
        items: { ...game.items },
        winScore: game.winScore,
        // 点の内訳は、終局してから出す
        scoreParts: game.isOver() ? structuredClone(game.scoreParts) : null,
        deckCount: game.deck.length,
        discard: [...game.discardPile],
        dominancePool: [...game.dominancePool],
        turnState: {
            actions: game.tt.actions, marchLeft: game.tt.marchLeft, recruited: game.tt.recruited, opsUsed: game.tt.opsUsed,
            decreeCol: game.tt.decreeCol, resolved: [...game.tt.resolved], added: game.tt.added, setupBuild: game.tt.setupBuild, acted: game.tt.acted, ...(game.tt.spread ? { spread: true } : {})
        },
        setupFaction: game.phase === 'setup' ? game.setupQueue[0] ?? null : null,
        prompt: prompt && prompt.seat === me ? { ...prompt } : null,
        waitingFor: prompt ? prompt.seat : null,
        legal: me !== null && actors.includes(me) ? game.legalActions(me) : [],
        peek: game.peek && game.peek.seat === me ? { ...game.peek, cards: [...game.peek.cards] } : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}

// ---- できない理由（自分のビューにある情報だけから作る） ----

// この段で、できなくてもボタンを薄く出しておく主な行動
export function mainActionsOf(view) {
    const me = view.players[view.you];
    if (!me) return [];
    const { phase, step } = view;
    switch (me.faction) {
        case 'marquise': return phase === 'daylight' ? ['move', 'battle', 'build', 'recruit', 'overwork', 'craft'] : [];
        case 'eyrie': return phase === 'daylight' && step === 'craft' ? ['craft'] : [];
        case 'alliance': return { birdsong: ['revolt', 'spread'], daylight: ['craft', 'mobilize', 'train'], evening: ['move', 'battle', 'recruit', 'organize'] }[phase] ?? [];
        default: return phase === 'daylight' ? ['move', 'battle', 'explore', 'aid', 'quest', 'strike', 'repair', 'craft'] : [];
    }
}

const enemiesAt = (view, faction, c) => {
    const m = view.map[c];
    return Object.entries(m.warriors).some(([f, n]) => f !== faction && n > 0)
        || m.buildings.some(b => b.faction !== faction) || m.tokens.some(t => t.faction !== faction)
        || (faction !== 'vagabond' && view.vagabond?.clearing === c);
};
const hasBase = (view) => (view.alliance?.bases.length ?? 0) > 0;

// その行動が今は取れない理由（1行）
export function blockedReason(view, type) {
    const me = view.players[view.you];
    const f = me.faction;
    const t = view.turnState;
    const hand = me.hand ?? [];
    const noFight = () => (view.map.some((m, c) => (m.warriors[f] ?? 0) > 0 && enemiesAt(view, f, c)) ? '今は戦闘できません' : '兵のいる空き地に相手がいません');
    if (f !== 'vagabond' && type === 'craft') {
        if (f === 'marquise' && t.acted) return '工作は、ほかの行動より前にします';
        return hand.some(id => CARDS[id].cost) ? '工作に要る印の駒が足りません' : '工作できる札がありません';
    }
    if (f === 'marquise') {
        if (t.actions <= 0 && !(type === 'move' && t.marchLeft > 0)) return '行動を使い切りました';
        if (type === 'move') return '動かせる兵がいません（出る先か今の空き地の支配が要ります）';
        if (type === 'battle') return noFight();
        if (type === 'recruit') return t.recruited ? 'この番はもう徴兵しました' : me.supply <= 0 ? `手元に兵がありません（${MARQUISE_WARRIORS}体まで）` : '徴兵所がありません';
        if (type === 'build') {
            const costs = Object.values(view.marquise.built).filter(n => n < 6).map(n => MARQUISE_COST[n]);
            if (costs.length === 0) return '建物の駒がもうありません';
            return view.marquise.wood < Math.min(...costs) ? '木材が足りません' : '木材が届く、支配している空き枠がありません';
        }
        if (type === 'overwork') return view.marquise.wood >= MARQUISE_WOOD ? '地図の木材が上限です' : '製材所の印に合う札がありません';
    }
    if (f === 'alliance') {
        if (type === 'revolt' && t.spread) return '暴動は、同調を広める前にします';
        if (type === 'revolt') return '同調者のいる空き地の印に合う支持者が2枚ありません';
        if (type === 'spread') {
            const cost = SYMPATHY_COST[view.alliance.sympathy];
            if (cost === undefined) return '同調者の駒がもうありません';
            const supporters = view.alliance.supporters ?? [];
            const enough = ['fox', 'rabbit', 'mouse'].some(suit => supporters.filter(id => CARDS[id].suit === suit || CARDS[id].suit === 'bird').length >= cost);
            return enough ? '支持者の印で広げられる空き地がありません' : '支持者が足りません';
        }
        if (type === 'mobilize') return '手札がありません';
        if (type === 'train') return !hasBase(view) ? '拠点がありません' : me.supply <= 0 ? '手元に兵がありません' : '拠点の印に合う札がありません';
        if (t.opsUsed >= view.alliance.officers) return view.alliance.officers === 0 ? '官吏がいないので作戦ができません' : '作戦を使い切りました';
        if (type === 'move') return '動かせる兵がいません';
        if (type === 'battle') return noFight();
        if (type === 'recruit') return !hasBase(view) ? '拠点がありません' : '手元に兵がありません';
        if (type === 'organize') return '兵がいて、同調者を置ける空き地がありません';
    }
    if (f === 'vagabond') {
        const vb = view.vagabond;
        const ready = (item) => vb.items.some(i => i.type === item && !i.exhausted && !i.damaged);
        const c = vb.clearing;
        if (type === 'repair') return vb.items.some(i => i.damaged) ? '金づちが足りません' : '傷ついたアイテムがありません';
        if (type === 'move') return '長靴が足りません';
        if (c === null) return '森の中ではできません';
        const others = enemiesAt(view, f, c);
        if (type === 'battle') return !ready('sword') ? '剣がありません' : 'ここに相手がいません';
        if (type === 'explore') return !view.map[c].ruin ? 'ここに遺跡がありません' : '松明がありません';
        if (type === 'aid') return !others ? 'ここに相手がいません' : !vb.items.some(i => !i.exhausted && !i.damaged) ? '使えるアイテムがありません' : '空き地の印に合う札がありません';
        if (type === 'quest') return '空き地の印に合うクエストがないか、アイテムが足りません';
        if (type === 'strike') return !ready('crossbow') ? '弩がありません' : 'ここに相手がいません';
        if (type === 'craft') return hand.some(id => CARDS[id].cost) ? '金づちが足りないか、空き地の印が合いません' : '工作できる札がありません';
    }
    return '今はできません';
}

// 札の説明の窓で、その札を今は使えない理由
export function cardBlockedReason(view, id) {
    const me = view.players[view.you];
    const card = CARDS[id];
    if (view.turn !== view.you) return '自分の番に使います';
    if (card.kind === 'ambush') return '待ち伏せは、攻撃を受けたときに出します';
    if (card.kind === 'dominance') return me.score < 10 ? '支配の札は10点以上で出せます' : '支配の札は昼に出します';
    if (!card.cost) return '今は使えません';
    if (card.item && view.items[card.item] <= 0) return 'この道具は、もう残っていません';
    if (card.kind === 'effect' && me.effects.some(e => CARDS[e].key === card.key)) return '同じ効果をもう持っています';
    if (view.phase !== 'daylight') return '工作は昼にします';
    return '工作に要る印の駒（道具）が足りません';
}
