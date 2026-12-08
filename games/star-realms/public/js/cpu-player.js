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
 * つよい：ふつうに加えて、廃棄の能力を早めに使い、耐久3以上の基地も壊し、交易の列の高いカードも廃棄して入れ替える
 * やさしい：できる手（出す・買う・攻撃・終わる）から無作為に選ぶ。約15%だけ、ふつうと同じ手を打つ
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { CARDS, EXPLORER } from './cards.js';

export const CPU_LEVELS = ['easy', 'normal', 'strong'];

// 旧い強さの名前（hard・expert・practice など）を今の3つに読み替える。保存・部屋の復元・画面の選択で使う
export function normalizeLevel(id) {
    if (['easy', 'practice', 'novice', '見習い'].includes(id)) return 'easy';
    if (['strong', 'hard', 'expert', 'master'].includes(id)) return 'strong';
    return 'normal';
}
// やさしいが、ふつうと同じ手を打つ割合（残りはできる手から無作為）
const EASY_SENSIBLE = 0.15;
const WEAK = new Set(['scout', 'viper']);

// ---- カードの値 ----

function cardValue(key, view, strong = false) {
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
    v += (strong ? 0.9 : 0.5) * Math.min(5, owned);
    if (strong) {
        // 出したときに入る数（交易・戦力・権威）も見る。ゲームが進むほど、買ったカードが回ってくる回数が減るので安いカードは見送る
        const gain = c.primary.reduce((s, e) => s + (e.trade ?? 0) + (e.combat ?? 0) + (e.authority ?? 0) * 0.5, 0);
        v += 0.35 * gain;
        if (view.turnNumber >= 18 && c.cost <= 2) v -= 1;
    }
    if (key === 'explorer') v = view.turnNumber < 8 ? 1.6 : 0.8;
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
        return { type: 'choose', cards: big && CARDS[big.key].cost >= 6 && CARDS[big.key].cost > view.turn.trade ? [big.id] : [] };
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
        const best = [...ships].sort((a, b) => cardValue(b.key, view) - cardValue(a.key, view))[0];
        return { type: 'choose', cards: best ? [best.id] : [] };
    }
    return { type: 'choose', cards: [] };
}

// ---- 手番 ----

// rand を渡さないときの迷い。見えている局面から作るので、同じ局面なら同じ手を選ぶ
function viewRandom(view) {
    const s = JSON.stringify(view);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return createRandom(h >>> 0);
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
        const late = view.turnNumber >= (level === 'strong' ? 10 : 14);
        const explorer = me.inPlay.find(x => x.key === 'explorer');
        if (late && explorer) return { type: 'scrap', card: explorer.id };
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
            if (bases.length && CARDS[bases[0].key].defense >= (level === 'strong' ? 3 : 4)) return { type: 'attack', target: bases[0].id };
            return { type: 'attack', target: 'player' };
        }
    }
    // 4. 獲得
    const affordable = [...view.tradeRow.filter(x => CARDS[x.key].cost <= view.turn.trade).map(x => ({ id: x.id, key: x.key })),
        ...(view.explorers > 0 && view.turn.trade >= EXPLORER.cost ? [{ id: 'explorer', key: 'explorer' }] : [])];
    if (affordable.length) {
        const best = affordable.sort((a, b) => cardValue(b.key, view, level === 'strong') - cardValue(a.key, view, level === 'strong'))[0];
        return { type: 'buy', card: best.id };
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
