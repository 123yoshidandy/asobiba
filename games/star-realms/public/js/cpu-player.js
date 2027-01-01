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
 * つよい：獲得するカード・能力の選択・攻撃の的・廃棄で使うかは、打てる手ごとの終局までの試し打ちで選ぶ（回数の上限は SEARCH。オンラインは ONLINE_SEARCH）。
 *         試し打ちの中と候補の元になる手は、交易・戦力・引く枚数・同盟・基地の耐久とゲームの進み具合から数にした見積もり（STRONG）
 * やさしい：できる手（出す・買う・攻撃・終わる）から無作為に選ぶ。約15%だけ、ふつうと同じ手を打つ
 */

import Game from './game.js';
import { createRandom, hashSeed, shuffle } from './random.js';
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

// 持ち物によらない分は、手番の進み（phaseTurns で打ち止め）とカードごとに覚えておく（試し打ちで何度も使う）
const valueParts = [];

function parts(key, turn) {
    const cache = (valueParts[turn] ??= new Map());
    let part = cache.get(key);
    if (!part) {
        const w = STRONG;
        const phase = Math.min(1, turn / w.phaseTurns);
        const c = CARDS[key];
        part = {
            own: w.cost * c.cost + effectsValue(c.primary, w, phase) + w.scrap * effectsValue(c.scrap, w, phase),
            ally: effectsValue(c.ally, w, phase)
        };
        cache.set(key, part);
    }
    return part;
}

function strongValue(key, view) {
    const w = STRONG;
    const turn = Math.min(w.phaseTurns, view.turnNumber);
    if (key === 'explorer') return w.explorer + w.explorerLate * Math.min(1, turn / w.phaseTurns);
    const c = CARDS[key];
    const me = view.players[view.you];
    let owned = 0;
    if (c.faction !== 'none') {
        for (const list of [me.hand, me.discard, me.inPlay, me.bases]) {
            if (list) for (const x of list) if (CARDS[x.key].faction === c.faction) owned++;
        }
    }
    owned = Math.min(5, owned);
    const part = parts(key, turn);
    let v = part.own + w.owned * owned;
    v += part.ally * Math.min(1, w.allyBase + w.allyOwned * owned);
    // 基地は捨て札を回らずに毎手番使える
    if (c.type !== 'ship') v += w.defense * c.defense;
    if (c.type === 'outpost') v += w.outpost;
    return v;
}

// 廃棄の効果のあるカード（スカウトから交易を得たあとに出したいので、後に出す）
const SCRAPS_OWN = new Set(Object.values(CARDS).filter(c => c.primary.some(e => e.scrapHandOrDiscard)).map(c => c.key));
const scrapsOwn = (key) => SCRAPS_OWN.has(key);

const lowValue = (key) => (key === 'viper' ? 0 : key === 'scout' ? 1 : 2 + CARDS[key].cost);

// ---- 選ぶもの ----

// 「どちらか」のうち、見積もりの高い方の番号
function bestOption(options, view) {
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    const hand = me.hand ?? [];
    const score = (effects) => effects.reduce((s, e) => s
        + (e.authority ? e.authority * (me.authority < 20 ? 1.5 : 0.4) : 0)
        + (e.trade ? e.trade * (view.turn.trade + e.trade >= 3 ? 1.2 : 0.8) : 0)
        + (e.combat ? e.combat * (opp.authority - view.turn.combat <= e.combat ? 3 : 0.9) : 0)
        + (e.drawPerBlob ? view.turn.blobPlayed * 2.2 : 0)
        + (e.recycle ? Math.min(2, hand.filter(x => WEAK.has(x.key)).length) * 1.4 : 0), 0);
    let best = 0;
    options.forEach((o, i) => { if (score(o) > score(options[best])) best = i; });
    return best;
}

// まだ使っていない「どちらか」がある自分の基地
const laterBases = (view) => view.players[view.you].bases.filter(x => view.turn.used[x.id]?.later);

function answerPrompt(view, level, rand) {
    const pr = view.prompt;
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    const hand = me.hand ?? [];
    const pick = (list, n) => list.slice(0, n).map(x => x.id);
    const byLow = (list) => [...list].sort((a, b) => lowValue(a.key) - lowValue(b.key));
    // あとで使える「どちらか」は、手札を出し切ってから選ぶ
    if (pr.kind === 'or') return { type: 'choose', option: pr.later ? 'later' : bestOption(pr.options, view) };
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
    // 使っていない能力があるうちは、手番を終えない
    const later = laterBases(view);
    later.forEach(b => actions.push({ type: 'use', card: b.id, option: 0 }, { type: 'use', card: b.id, option: 1 }));
    if (!later.length) actions.push({ type: 'end' });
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
        return { type: 'play', card: (hand.find(x => !scrapsOwn(x.key)) ?? hand[0]).id };
    }
    const outposts = opp.bases.filter(b => CARDS[b.key].type === 'outpost');
    const combat = view.turn.combat;
    // あとで使うことにした「どちらか」（引いた札は、次にここへ来る前に出す）
    const [ready] = laterBases(view);
    if (ready) return { type: 'use', card: ready.id, option: bestOption(CARDS[ready.key].primary.find(e => e.or).or, view) };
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

// ---- つよい：試し打ち ----
// 見えないもの（相手の手札と山札の分かれ方、両方の山札の並び、交易デッキの並び）を混ぜ直した写しで、
// 候補の手ごとに、全員が見積もりの打ち方（strong の値）で先へ進め、勝ち負けか形勢の平均で選ぶ。
// 使うのは公開された情報だけ：どのカードがだれのデッキにあるかは、獲得と廃棄がすべて公開なので数えられる（並びは捨ててから混ぜる）

// steps：1手の試し打ちで進める操作の数の上限。samples：候補ごとの回数の上限。turns：試し打ちで進める手番の数。prior：見積もりの手への加点（勝率）
export const SEARCH = { steps: 50000, samples: 200, turns: 60, prior: 0.06, power: 1, margin: 200 };
// オンライン対戦のサーバー用。人の番になるまで CPU の手を続けて計算するので、手数を減らす
export const ONLINE_SEARCH = { ...SEARCH, steps: 18000 };

const sorted = (list) => [...list].sort((a, b) => a - b);

// 同盟の相手がいるか（game.js の hasAlly と同じ結果。試し打ちで何度も呼ぶので、入れ物を作らずに調べる）
function quickHasAlly(id) {
    const p = this.players[this.current];
    const used = this.turn.used;
    const mine = CARDS[this.cards[id]].faction;
    const as = used[id]?.as;
    const other = as ? CARDS[as].faction : 'none';
    for (const list of [p.inPlay, p.bases]) {
        for (const x of list) {
            if (x === id) continue;
            const key = this.cards[x];
            if (key === 'mechWorld') return true;
            const f = CARDS[key].faction;
            if (f !== 'none' && (f === mine || f === other)) return true;
            const copied = used[x]?.as;
            if (copied) {
                const g = CARDS[copied].faction;
                if (g !== 'none' && (g === mine || g === other)) return true;
            }
        }
    }
    return false;
}

// 試し打ち用の写し
function imagine(game, seat, random) {
    const copy = Object.create(Game.prototype);
    const players = game.players.map(p => {
        const q = { ...p, discard: [...p.discard], inPlay: [...p.inPlay], bases: [...p.bases] };
        if (p.id === seat) {
            q.hand = [...p.hand];
            q.deck = shuffle(sorted(p.deck), random);
        } else {
            const pool = shuffle(sorted([...p.hand, ...p.deck]), random);
            q.hand = pool.splice(0, p.hand.length);
            q.deck = pool;
        }
        return q;
    });
    const used = {};
    Object.entries(game.turn.used).forEach(([id, u]) => { used[id] = { ...u }; });
    Object.assign(copy, {
        options: { rules: game.options.rules }, random, cpuSalt: 0,
        cards: [...game.cards], objects: [], players,
        tradeDeck: shuffle(sorted(game.tradeDeck), random),
        tradeRow: [...game.tradeRow], explorers: game.explorers, scrapHeap: [...game.scrapHeap],
        current: game.current, turnNumber: game.turnNumber, phase: game.phase, winner: game.winner,
        turn: { ...game.turn, used }, prompts: game.prompts.map(p => ({ ...p })),
        commands: [], logs: [], logDropped: 0, events: [], eventSeq: 0, lastError: null,
        emit: () => {}, log: () => {}, hasAlly: quickHasAlly
    });
    return copy;
}

// 見積もりの打ち方が読む形（記録を省いた軽いビュー）
function lightView(game, seat) {
    const card = (id) => (game.objects[id] ??= { id, key: game.cards[id] });
    const pr = game.prompts[0] ?? null;
    return {
        you: seat, turnNumber: game.turnNumber, phase: game.phase, answering: [pr?.seat ?? game.current],
        players: game.players.map(p => ({
            authority: p.authority, hand: p.id === seat ? p.hand.map(card) : null,
            discard: p.discard.map(card), inPlay: p.inPlay.map(card), bases: p.bases.map(card)
        })),
        tradeRow: game.tradeRow.map(card), explorers: game.explorers, turn: game.turn, prompt: pr
    };
}

// 写しを1手進める
function advance(copy, seat, command) {
    if (copy[`check_${command.type}`](seat, command)) return false;
    copy[`do_${command.type}`](seat, command);
    if (copy.phase !== 'end') copy.triggerAllies();
    copy.skipImpossiblePrompts();
    copy.checkWin();
    return true;
}

// デッキの強さ：持っているカードの値の平均
function power(copy, p, view) {
    const all = [...p.deck, ...p.hand, ...p.discard, ...p.inPlay, ...p.bases];
    return all.reduce((sum, id) => sum + (WEAK.has(copy.cards[id]) ? 0 : strongValue(copy.cards[id], view)), 0) / Math.max(8, all.length);
}

// seat から見た形勢（0〜1）
function judge(copy, seat, search) {
    // 勝ち負けに、権威の差を少し足す（同じ勝ちでも、余裕のある方を選ぶ）
    if (copy.phase === 'end') {
        const margin = (copy.players[seat].authority - copy.players[1 - seat].authority) / search.margin;
        return (copy.winner === seat ? 1 : 0) + Math.max(-0.25, Math.min(0.25, margin));
    }
    const view = lightView(copy, seat);
    const me = copy.players[seat];
    const opp = copy.players[1 - seat];
    const lead = (me.authority - opp.authority) / 25
        + search.power * (power(copy, me, { ...view, you: seat }) - power(copy, opp, { ...view, you: 1 - seat }));
    return 1 / (1 + Math.exp(-2 * lead));
}

// command を打ってから先へ進める。打った手の数と、形勢を返す
function playOut(copy, seat, command, random, search) {
    if (!advance(copy, seat, command)) return { steps: 1, value: -1 };
    const last = copy.turnNumber + search.turns;
    let steps = 1;
    while (copy.phase !== 'end' && copy.turnNumber < last && steps < 1500) {
        const actor = copy.prompts[0]?.seat ?? copy.current;
        // 手札を出すだけの操作は、ビューを作らずに決める（chooseCommand の手札を出す順と同じ）
        const hand = copy.prompts.length ? null : copy.players[actor].hand;
        const next = hand?.length
            ? { type: 'play', card: hand.find(id => !scrapsOwn(copy.cards[id])) ?? hand[0] }
            : chooseCommand(lightView(copy, actor), 'strong', random);
        if (!(next && advance(copy, actor, next)) && !advance(copy, actor, { type: 'end' })) break;
        steps++;
    }
    return { steps, value: judge(copy, seat, search) };
}

// 調べる手（最初は、見積もりで選ぶ手）
function candidates(view, base) {
    const list = [base];
    const add = (command) => {
        const key = JSON.stringify(command);
        if (!list.some(c => JSON.stringify(c) === key)) list.push(command);
    };
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    const pr = view.prompt;
    if (pr) {
        if (pr.kind === 'or' && !pr.later) pr.options.forEach((_, option) => add({ type: 'choose', option }));
        if (pr.kind === 'scrapRow') {
            add({ type: 'choose', cards: [] });
            view.tradeRow.forEach(x => add({ type: 'choose', cards: [x.id] }));
        }
        if (pr.kind === 'destroyBase') opp.bases.forEach(x => add({ type: 'choose', cards: [x.id] }));
        if (pr.kind === 'scrapCards' || pr.kind === 'brainWorld') {
            add({ type: 'choose', cards: [] });
            const seen = new Set();
            [...me.discard, ...(me.hand ?? [])].forEach(x => {
                if (seen.has(x.key) || !(WEAK.has(x.key) || x.key === 'explorer')) return;
                seen.add(x.key);
                add({ type: 'choose', cards: [x.id] });
            });
        }
    } else if (base.type === 'use') {
        add({ type: 'use', card: base.card, option: 1 - base.option });
    } else if (base.type === 'buy' || base.type === 'end') {
        view.tradeRow.filter(x => CARDS[x.key].cost <= view.turn.trade).forEach(x => add({ type: 'buy', card: x.id }));
        if (view.explorers > 0 && view.turn.trade >= EXPLORER.cost) add({ type: 'buy', card: 'explorer' });
        add({ type: 'end' });
    } else if (base.type === 'attack') {
        const outposts = opp.bases.filter(b => CARDS[b.key].type === 'outpost');
        (outposts.length ? outposts : opp.bases).filter(b => CARDS[b.key].defense <= view.turn.combat).forEach(b => add({ type: 'attack', target: b.id }));
        if (!outposts.length) add({ type: 'attack', target: 'player' });
    }
    return list;
}

function chooseStrong(game, seat, search) {
    const view = createGameView(game, seat);
    const me = view.players[seat];
    const opp = view.players[1 - seat];
    // 乱数の種は、公開されている情報から作る
    const seed = hashSeed(JSON.stringify([seat, view.turnNumber, view.turn.trade, view.turn.combat, view.prompt?.kind ?? null, me.authority, opp.authority,
        me.hand, me.discard, me.bases, me.inPlay, opp.discard, opp.bases, view.tradeRow]));
    const base = chooseCommand(view, 'strong', createRandom(seed));
    if (!base) return base;
    // とどめは迷わない
    if (base.type === 'attack' && base.target === 'player' && view.turn.combat >= opp.authority) return base;
    const list = candidates(view, base);
    if (list.length < 2) return base;
    const seeds = createRandom(seed ^ 0x5bd1e995);
    // 回を分けて調べ、区切りごとに下の半分を落として、残りに手数を回す
    let alive = list.map((command, i) => ({ command, total: 0, count: 0, bias: i === 0 ? search.prior : 0 }));
    const value = (item) => item.total / item.count + item.bias;
    const rounds = Math.max(1, Math.ceil(Math.log2(list.length)));
    for (let r = 0; r < rounds; r++) {
        let steps = 0;
        let k = 0;
        while (k < search.samples && (k < 2 || steps < search.steps / rounds)) {
            const next = Math.floor(seeds() * 2 ** 32);
            alive.forEach(item => {
                // どの候補も、同じ配り・同じ乱数で比べる
                const random = createRandom(next);
                const result = playOut(imagine(game, seat, random), seat, item.command, random, search);
                steps += result.steps;
                item.total += result.value;
                item.count++;
            });
            k++;
        }
        alive.sort((a, b) => value(b) - value(a));
        if (r < rounds - 1) alive = alive.slice(0, Math.max(2, Math.ceil(alive.length / 2)));
    }
    return alive[0].command;
}

// 操作を待っている CPU に1手打たせる。通らなければ、いちばん単純な手で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level, search = SEARCH) {
    if (seat === null) return null;
    const view = createGameView(game, seat);
    const strength = normalizeLevel(level ?? game.players[seat].cpuLevel ?? 'normal');
    const command = strength === 'strong' ? chooseStrong(game, seat, search) : chooseCommand(view, strength, cpuRandom(game, seat));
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
