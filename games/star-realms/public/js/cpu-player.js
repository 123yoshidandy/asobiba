/**
 * CPU の判断（DOM に依存しない）
 * chooseCommand はビューだけを見て決める。相手の手札や山札の並び、交易デッキの並びはのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう
 * - 手札は全部出す。廃棄の効果では、スカウトとバイパーを捨て札から先に廃棄する
 * - 獲得：カードの値（費用＋引く効果・前哨・廃棄の効果の上乗せ＋持っている同じ勢力の数）がいちばん高いものから、交易が続く限り買う
 * - 攻撃：とどめを刺せるなら権威へ。前哨は先に壊す。ほかの基地は、壊せて値打ちがあれば壊し、残りで権威を攻撃する
 * - 選ぶもの：権威が少なければ権威を、交易が足りそうなら交易を選ぶ。廃棄のエクスプローラーは、とどめのときと後半に使う
 * つよい：獲得するカードを、交易・戦力・引く枚数・同盟・基地の耐久とゲームの進み具合から数にして選び、値の低いカードは取らない。
 *         終盤は安い艦も廃棄して使う。数は CPU どうしの対戦で選んだ（STRONG）
 * やさしい：できる手（出す・買う・攻撃・終わる）から無作為に選ぶ。約15%だけ、ふつうと同じ手を打つ
 */

import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { CARDS, EXPLORER } from './cards.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };

// 旧い強さの名前（hard・expert・practice など）を今の3つに読み替える。保存・部屋の復元・画面の選択で使う
export const normalizeLevel = createNormalizeLevel();
// やさしいが、ふつうと同じ手を打つ割合（残りはできる手から無作為）
const EASY_SENSIBLE = 0.15;
const WEAK = new Set(['scout', 'viper']);

// ---- カードの値 ----

function cardValue(key, view) {
    const c = CARDS[key];
    let v = c.cost;
    const all = [...c.primary, ...c.ally, ...c.scrap];
    if (all.some(e => e.draw || e.drawIfBases || e.drawPerBlob)) v += 1.5;
    if (all.some(e => e.scrapHandOrDiscard || e.brainWorld)) v += view.turnNumber < 12 ? 1.2 : 0;
    if (c.type === 'outpost') v += 0.5;
    if (c.type !== 'ship') v += 0.4 * Math.min(4, c.defense) / 4;
    // 同じ勢力を集めると同盟の能力が出やすい
    const me = view.players[view.you];
    const owned = [...(me.hand ?? []), ...me.discard, ...me.inPlay, ...me.bases].filter(x => CARDS[x.key].faction === c.faction && c.faction !== 'none').length;
    v += 0.5 * Math.min(5, owned);
    if (key === 'explorer') v = view.turnNumber < 8 ? 1.6 : 0.8;
    return v;
}

// ---- つよいの値 ----
// 自分対自分の対戦で数を選んだ（README の表）

export const STRONG = {
    cost: 0.5, trade: 0.94, tradeLate: -0.4, combat: 0.6, combatLate: 0.4, authority: 0.33, draw: 2,
    thin: 1.2, discard: 0.8, allyBase: 0.34, allyOwned: 0.16, owned: 0.3, defense: 0.35, outpost: 0.5, scrap: 0.15,
    minBuy: 0, explorer: 2, explorerLate: -2.2, phaseTurns: 25,
    breakBase: 4, explorerScrapTurn: 10, weakScrapTurn: 20, rowDeny: 6
};

// 効果の列の値。「どちらか」は高い方を取る
function effectsValue(effects, w, phase) {
    let v = 0;
    for (const e of effects) {
        if (e.trade) v += e.trade * (w.trade + w.tradeLate * phase);
        if (e.combat) v += e.combat * (w.combat + w.combatLate * phase);
        if (e.authority) v += e.authority * w.authority;
        if (e.draw || e.drawIfBases || e.drawPerBlob || e.drawThenScrapHand) v += w.draw * (e.draw ?? 1);
        if (e.scrapHandOrDiscard || e.brainWorld || e.drawThenScrapHand) v += w.thin * (1 - phase) * (e.scrapHandOrDiscard ?? 1.5);
        if (e.recycle) v += w.draw * 0.5;
        if (e.oppDiscard) v += w.discard * e.oppDiscard;
        if (e.destroyBase || e.scrapRow) v += 0.5;
        if (e.topdeckNext || e.freeShipTop || e.copyShip || e.allyAll || e.fleetHq) v += 1.5;
        if (e.or) v += Math.max(...e.or.map(list => effectsValue(list, w, phase)));
    }
    return v;
}

function strongValue(key, view) {
    const w = STRONG;
    const phase = Math.min(1, view.turnNumber / w.phaseTurns);
    if (key === 'explorer') return w.explorer + w.explorerLate * phase;
    const c = CARDS[key];
    const me = view.players[view.you];
    const owned = Math.min(5, [...(me.hand ?? []), ...me.discard, ...me.inPlay, ...me.bases].filter(x => CARDS[x.key].faction === c.faction && c.faction !== 'none').length);
    let v = w.cost * c.cost + effectsValue(c.primary, w, phase) + w.scrap * effectsValue(c.scrap, w, phase) + w.owned * owned;
    v += effectsValue(c.ally, w, phase) * Math.min(1, w.allyBase + w.allyOwned * owned);
    // 基地は捨て札を回らずに毎手番使える
    if (c.type !== 'ship') v += w.defense * c.defense;
    if (c.type === 'outpost') v += w.outpost;
    return v;
}

const lowValue = (key) => (key === 'viper' ? 0 : key === 'scout' ? 1 : 2 + CARDS[key].cost);

// ---- 選ぶもの ----

function answerPrompt(view, level, rand) {
    const pr = view.prompt;
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    const hand = me.hand ?? [];
    const pick = (list, n) => list.slice(0, n).map(x => x.id);
    const byLow = (list) => [...list].sort((a, b) => lowValue(a.key) - lowValue(b.key));
    if (pr.kind === 'or') {
        const score = (effects) => effects.reduce((s, e) => s
            + (e.authority ? e.authority * (me.authority < 20 ? 1.5 : 0.4) : 0)
            + (e.trade ? e.trade * (view.turn.trade + e.trade >= 3 ? 1.2 : 0.8) : 0)
            + (e.combat ? e.combat * (opp.authority - view.turn.combat <= e.combat ? 3 : 0.9) : 0)
            + (e.drawPerBlob ? view.turn.blobPlayed * 2.2 : 0)
            + (e.recycle ? Math.min(2, hand.filter(x => WEAK.has(x.key)).length) * 1.4 : 0), 0);
        let best = 0;
        pr.options.forEach((o, i) => { if (score(o) > score(pr.options[best])) best = i; });
        return { type: 'choose', option: best };
    }
    if (pr.kind === 'discard') return { type: 'choose', cards: pick(byLow(hand), pr.count) };
    if (pr.kind === 'scrapHand') return { type: 'choose', cards: pick(byLow(hand), 1) };
    if (pr.kind === 'scrapCards' || pr.kind === 'brainWorld') {
        // 捨て札のバイパー・スカウトを先に（手札のスカウトはこの手番の交易になるため後）
        const weak = [...me.discard.filter(x => WEAK.has(x.key)), ...hand.filter(x => x.key === 'viper'), ...hand.filter(x => x.key === 'scout')];
        return { type: 'choose', cards: pick(weak, pr.max) };
    }
    if (pr.kind === 'recycle') return { type: 'choose', cards: pick(hand.filter(x => WEAK.has(x.key)), pr.max) };
    if (pr.kind === 'scrapRow') {
        const big = [...view.tradeRow].sort((a, b) => CARDS[b.key].cost - CARDS[a.key].cost)[0];
        const min = level === 'strong' ? STRONG.rowDeny : 6;
        return { type: 'choose', cards: big && CARDS[big.key].cost >= min && CARDS[big.key].cost > view.turn.trade ? [big.id] : [] };
    }
    if (pr.kind === 'destroyBase') {
        const best = [...opp.bases].sort((a, b) => CARDS[b.key].defense - CARDS[a.key].defense)[0];
        return { type: 'choose', cards: best ? [best.id] : [] };
    }
    if (pr.kind === 'copyShip') {
        const ships = me.inPlay.filter(x => x.id !== pr.source && CARDS[x.key].type === 'ship');
        const best = [...ships].sort((a, b) => CARDS[b.key].cost - CARDS[a.key].cost)[0];
        return { type: 'choose', cards: [best.id] };
    }
    if (pr.kind === 'freeShip') {
        const ships = view.tradeRow.filter(x => CARDS[x.key].type === 'ship');
        const value = level === 'strong' ? strongValue : cardValue;
        const best = [...ships].sort((a, b) => value(b.key, view) - value(a.key, view))[0];
        return { type: 'choose', cards: best ? [best.id] : [] };
    }
    return { type: 'choose', cards: [] };
}

// ---- 手番 ----

// rand を渡さないときの迷い。見えている局面から作るので、同じ局面なら同じ手を選ぶ
function viewRandom(view) {
    const s = JSON.stringify(view);
    return createRandom(hashSeed(s));
}

// やさしい：できる手から無作為に選ぶ
function randomCommand(view, rand) {
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    const pick = (list) => list[Math.floor(rand() * list.length)];
    if (view.prompt) {
        const pr = view.prompt;
        const hand = me.hand ?? [];
        if (pr.kind === 'or') return { type: 'choose', option: Math.floor(rand() * pr.options.length) };
        if (pr.kind === 'discard' || pr.kind === 'scrapHand') {
            const n = pr.kind === 'discard' ? pr.count : 1;
            const ids = hand.map(x => x.id);
            const cards = [];
            while (cards.length < n && ids.length) cards.push(ids.splice(Math.floor(rand() * ids.length), 1)[0]);
            return { type: 'choose', cards };
        }
        return null; // それ以外の選択は、ふつうの答えで進める
    }
    const hand = me.hand ?? [];
    const actions = hand.map(x => ({ type: 'play', card: x.id }));
    const outposts = opp.bases.filter(b => CARDS[b.key].type === 'outpost');
    const combat = view.turn.combat;
    if (combat > 0) {
        if (!outposts.length && combat >= opp.authority) actions.push({ type: 'attack', target: 'player' });
        if (!outposts.length) actions.push({ type: 'attack', target: 'player' });
        const targets = (outposts.length ? outposts : opp.bases).filter(b => CARDS[b.key].defense <= combat);
        targets.forEach(b => actions.push({ type: 'attack', target: b.id }));
    }
    view.tradeRow.filter(x => CARDS[x.key].cost <= view.turn.trade).forEach(x => actions.push({ type: 'buy', card: x.id }));
    if (view.explorers > 0 && view.turn.trade >= EXPLORER.cost) actions.push({ type: 'buy', card: 'explorer' });
    actions.push({ type: 'end' });
    return pick(actions);
}

export function chooseCommand(view, level = 'normal', rand = viewRandom(view)) {
    level = normalizeLevel(level);
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    if (view.phase === 'end' || !view.answering.includes(view.you)) return null;
    if (level === 'easy') {
        if (rand() >= EASY_SENSIBLE) {
            const command = randomCommand(view, rand);
            if (command) return command;
        }
        level = 'normal';
    }
    if (view.prompt) return answerPrompt(view, level, rand);
    const hand = me.hand ?? [];
    // 1. 手札を出す（ふつうは、廃棄の効果のあるカードを後に出して、スカウトから交易を得てから廃棄する）
    if (hand.length) {
        const order = [...hand].sort((a, b) => {
            const s = (k) => (CARDS[k].primary.some(e => e.scrapHandOrDiscard) ? 1 : 0);
            return s(a.key) - s(b.key);
        });
        return { type: 'play', card: order[0].id };
    }
    const outposts = opp.bases.filter(b => CARDS[b.key].type === 'outpost');
    const combat = view.turn.combat;
    // 2. 廃棄の能力（ふつう）：とどめを刺せるとき、または後半のエクスプローラー
    {
        const scrappable = [...me.inPlay, ...me.bases].filter(x => CARDS[view.turn.used[x.id]?.as ?? x.key].scrap.length);
        const combatFrom = (x) => CARDS[view.turn.used[x.id]?.as ?? x.key].scrap.reduce((s, e) => s + (e.combat ?? 0), 0);
        const extra = scrappable.reduce((s, x) => s + (me.inPlay.some(y => y.id === x.id) ? combatFrom(x) : 0), 0);
        if (!outposts.length && combat < opp.authority && combat + extra >= opp.authority) {
            const x = scrappable.find(y => me.inPlay.some(z => z.id === y.id) && combatFrom(y) > 0);
            if (x) return { type: 'scrap', card: x.id };
        }
        const late = view.turnNumber >= (level === 'strong' ? STRONG.explorerScrapTurn : 14);
        const explorer = me.inPlay.find(x => x.key === 'explorer');
        if (late && explorer) return { type: 'scrap', card: explorer.id };
        // つよい：終盤は、安い艦や基地を廃棄して使い、デッキを薄くする
        if (level === 'strong' && view.turnNumber >= STRONG.weakScrapTurn) {
            const weak = scrappable.find(x => CARDS[x.key].cost <= 3 && CARDS[x.key].type === 'ship');
            if (weak) return { type: 'scrap', card: weak.id };
        }
    }
    // 3. 攻撃
    if (combat > 0) {
        if (!outposts.length && combat >= opp.authority) return { type: 'attack', target: 'player' };
        const breakable = (list) => list.filter(b => CARDS[b.key].defense <= combat).sort((a, b) => CARDS[b.key].defense - CARDS[a.key].defense);
        if (outposts.length) {
            const [o] = breakable(outposts);
            if (o) return { type: 'attack', target: o.id };
        } else {
            const bases = breakable(opp.bases);
            if (bases.length && CARDS[bases[0].key].defense >= (level === 'strong' ? STRONG.breakBase : 4)) return { type: 'attack', target: bases[0].id };
            return { type: 'attack', target: 'player' };
        }
    }
    // 4. 獲得
    const affordable = [...view.tradeRow.filter(x => CARDS[x.key].cost <= view.turn.trade).map(x => ({ id: x.id, key: x.key })),
        ...(view.explorers > 0 && view.turn.trade >= EXPLORER.cost ? [{ id: 'explorer', key: 'explorer' }] : [])];
    if (affordable.length) {
        const value = level === 'strong' ? strongValue : cardValue;
        const best = affordable.sort((a, b) => value(b.key, view) - value(a.key, view))[0];
        // つよい：値の低いカードは、デッキが重くなるので取らない
        if (level !== 'strong' || value(best.key, view) > STRONG.minBuy) return { type: 'buy', card: best.id };
    }
    return { type: 'end' };
}

// CPU 用の乱数（ゲームの乱数とは別）
export const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 人の席のおすすめの手（ヒント）。CPU（ふつう）と同じ判断を、その席のビューだけで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCommand(createGameView(game, seat), 'normal', cpuRandom(game, seat));
}

// 操作を待っている CPU に1手打たせる。通らなければ、いちばん単純な手で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null) return null;
    const view = createGameView(game, seat);
    const command = chooseCommand(view, level ?? game.players[seat].cpuLevel ?? 'normal', cpuRandom(game, seat));
    if (command && game.applyCommand(seat, command)) return command;
    const simple = view.prompt ? simpleAnswer(game, seat) : { type: 'end' };
    return game.applyCommand(seat, simple) ? simple : null;
}

// 選ぶものに、条件を満たすいちばん小さい答えで答える
function simpleAnswer(game, seat) {
    const pr = game.prompts[0];
    const p = game.players[seat];
    if (pr.kind === 'or') return { type: 'choose', option: 0 };
    if (pr.kind === 'discard') return { type: 'choose', cards: p.hand.slice(0, pr.count) };
    if (pr.kind === 'scrapHand') return { type: 'choose', cards: p.hand.slice(0, 1) };
    if (pr.kind === 'copyShip') return { type: 'choose', cards: [p.inPlay.find(x => x !== pr.source && CARDS[game.keyOf(x)].type === 'ship')] };
    return { type: 'choose', cards: [] };
}
