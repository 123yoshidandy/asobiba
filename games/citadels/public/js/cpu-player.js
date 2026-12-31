/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（自分の手札と役割、全員の都市・金・手札の枚数、明かされた役割、自分が選んだときに見た候補）だけを見て決める
 * ほかの人の手札・伏せた役割・山の並びはのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう：
 * - 役割：自分の都市・手札・金から、役割ごとの値打ちを見積もって選ぶ（王冠、色の収入、建築家で建てられる数、将軍で狙える相手、盗賊で取れそうな金）
 *   2人のときに伏せて捨てる役割は、相手にとって値打ちの高いもの
 * - 推測：自分が選んだときに見た候補から、どの役割がだれの手にありそうかを出す
 *   候補になかった役割は自分より前に選んだ人、候補に残っていた役割は自分より後に選んだ人（どちらも伏せた札の見込みも残す）
 *   その中で、その人にとっての値打ちが高い役割ほど、持っていそうと見る
 * - 暗殺者：先頭の人（得点の見込みと完成までの近さ）が持っていそうな役割を殺す。盗賊：金を多く持つ人が持っていそうな役割を狙う
 * - 建てる順：手札から、今の金で建てられる組み合わせ（建築家は3つまで）を全部比べ、得点・新しい色・役割の収入・紫の効果の合計が一番高いものを選ぶ
 *   収入の色の地区を建てるなら、建ててから収入を受け取る
 * - 将軍：完成が近い人か先頭の人の地区を、安く壊せるときに壊す
 * つよい：打てる手ごとに、見えないものを配り直した写しでゲームの終わりまで試し打ちし、相手の一番との点差と勝ちが一番よい手を選ぶ
 *   試し打ちの中の打ち方は上の見積もり（役割選びの迷いをなくし、王と商人を軽く見る）。打ち切りは進める操作の数で、オンラインは量を減らすか、試し打ちをしない（onlineSearch）
 * やさしい：ほとんど（EASY_SENSIBLE を除く）、今できる操作からでたらめに選ぶ。ときどきだけ、ふつうと同じ手
 */

import Game from './game.js';
import { createRandom, hashSeed, shuffle } from './random.js';
import { createGameView } from './game-view.js';
import { CHARACTERS, CHARACTER_ORDER, DISTRICTS, COLOR_ORDER, CARD_COUNT, cardType, cardInfo, districtPoints } from './cards.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
const EASY_SENSIBLE = 0.15;

// 強さの id を easy / normal / strong にそろえる。旧 id（hard・expert・master…）と入門系は読み替え、知らない値は normal
export const normalizeLevel = createNormalizeLevel();

// CPU 用の乱数（ゲームの乱数とは別）
const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

// 紫の地区の効果の値打ち（得点とは別に足す）
const PURPLE_BONUS = { hauntedCity: 1.5, keep: 0.5, laboratory: 1.5, smithy: 1.5, graveyard: 0.5, observatory: 1, schoolOfMagic: 1.5, library: 2, greatWall: 0.5, university: 0, dragonGate: 0 };

// 見積もりの重み（chooseCommand が強さに合わせて T を切り替える。同期で動くので、入れ替わらない）
// つよい：王冠の役割（王）を軽く見て、商人を少し軽く見る。役割選びの迷いをなくす（対戦で比べて決めた）
const TUN = {
    normal: { draftNoise: 0.4, reachW: 0.8, destroyMin: 1.5, smithyGold: 4, king: 1.5, merchant: 1.3, bishop: 0.4, assassin: 1.6 },
    strong: { draftNoise: 0, reachW: 0.8, destroyMin: 1.5, smithyGold: 4, king: 0.5, merchant: 1.0, bishop: 0.4, assassin: 1.6 }
};
let T = TUN.normal;

const typesOf = (cards) => cards.map(cardType);
const colorCount = (city, color) => city.filter(id => cardInfo(id).color === color || cardType(id) === 'schoolOfMagic').length;

// ---- 盤面の見積もり ----

// 今の得点の見込み（地区の得点と色）
function cityPoints(p) {
    const points = p.city.reduce((s, id) => s + districtPoints(cardType(id)), 0);
    const colors = new Set(p.city.map(id => cardInfo(id).color));
    return points + colors.size * 0.6;
}

// 先頭らしさ：得点の見込みと、完成までの近さ
function threat(view, p) {
    const left = view.completeCity - p.city.length;
    return cityPoints(p) + p.gold * 0.4 + p.handCount * 0.4 + (left <= 1 ? 8 : left <= 2 ? 4 : 0);
}

// 手札のうち、建てる意味のある札（都市と同じ名前でない）
const useful = (p, hand) => hand.filter(id => !p.city.some(c => cardType(c) === cardType(id)));

// 地区を建てたときの値打ち
function districtValue(p, id, character, extraTypes = []) {
    const info = cardInfo(id);
    const type = cardType(id);
    const have = [...typesOf(p.city), ...extraTypes];
    const haveColors = new Set(have.map(t => DISTRICTS[t].color));
    let value = districtPoints(type);
    if (!haveColors.has(info.color)) value += 1.2 + (haveColors.size === 4 ? 2 : 0);
    if (info.color === 'purple') value += PURPLE_BONUS[type] ?? 0;
    const income = character && CHARACTERS[character].income;
    if (income && income === info.color) value += 0.8;
    else if (info.color !== 'purple') value += 0.3 * colorCount(p.city, info.color);
    return value;
}

// 役割の値打ち（その人から見て）。view は見る人のビュー、p は値打ちを見積もる人
function characterValue(view, p, character, { ownHand = null } = {}) {
    const others = view.players.filter(o => o.id !== p.id);
    const hand = ownHand ?? [];
    const income = CHARACTERS[character].income;
    let value = income ? colorCount(p.city, income) : 0;
    const handCount = p.handCount;
    const leaderNear = others.some(o => view.completeCity - o.city.length <= 2);
    switch (character) {
        case 'assassin': value += T.assassin + (leaderNear ? 0.8 : 0); break;
        case 'thief': value += Math.max(0, ...others.map(o => o.gold)) * 0.45; break;
        case 'magician': {
            const most = Math.max(0, ...others.map(o => o.handCount));
            value += handCount <= 1 ? Math.max(0.8, (most - handCount) * 0.7) : 0.6;
            break;
        }
        case 'king': value += T.king; break;
        case 'bishop': value += T.bishop + p.city.length * 0.15; break;
        case 'merchant': value += T.merchant; break;
        case 'architect': {
            const affordable = ownHand ? useful(p, hand).filter(id => cardInfo(id).cost <= p.gold + 2).length : Math.min(handCount, Math.floor(p.gold / 3));
            value += 0.8 + Math.min(2, Math.max(0, affordable - 1)) * 1.6 + (handCount === 0 ? 0.8 : 0);
            break;
        }
        case 'warlord': value += leaderNear ? 1.6 : 0.6; break;
    }
    return value;
}

// ---- 役割の推測 ----

// 役割ごとに、持っていそうな人の見込み { character: { seat: 確率, faceDown: 確率 } }
export function guessHolders(view) {
    const me = view.players[view.you];
    const d = view.draft;
    const unknown = CHARACTER_ORDER.filter(c => !me.characters.includes(c) && !d.faceUp.includes(c) && !d.discarded.includes(c));
    const steps = d.steps;
    const myPicks = steps.map((s, i) => ({ ...s, i })).filter(s => s.seat === view.you && s.kind === 'pick').map(s => s.i);
    const offers = d.offers;
    const result = {};
    unknown.forEach(c => {
        // c があった最後の候補と、なかった最初の候補から、c を選んだかもしれない手順の範囲を出す
        let from = 0;
        let to = steps.length - 1;
        offers.forEach(o => {
            if (o.options.includes(c)) from = Math.max(from, o.step + 1);
            else to = Math.min(to, o.step - 1);
        });
        if (!offers.length && myPicks.length) to = myPicks[0] - 1;
        const weights = {};
        for (let i = from; i <= to; i++) {
            const s = steps[i];
            if (s.kind !== 'pick' || s.seat === view.you) continue;
            const p = view.players[s.seat];
            weights[s.seat] = (weights[s.seat] ?? 0) + Math.max(0.3, characterValue(view, p, c));
        }
        // 明かされた役割の持ち主は分かっている
        if (view.revealed[c] !== undefined) {
            result[c] = { [view.revealed[c]]: 1 };
            return;
        }
        weights.faceDown = 0.9;
        const total = Object.values(weights).reduce((s, v) => s + v, 0);
        result[c] = Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, v / total]));
    });
    return result;
}

// ---- 手を選ぶ ----

// ヒント：人が操作する番に、CPU（ふつう）が選ぶ操作。CPU と同じく、その人のビューだけで決める。手は打たない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCommand(game, seat, 'normal');
}

// やさしい：今できる操作からでたらめに選ぶ
function chooseRandom(view, rand) {
    const me = view.players[view.you];
    const pickOf = (list) => list[Math.floor(rand() * list.length)];
    switch (view.phase) {
        case 'draft': {
            const d = view.draft;
            if (d.kind === 'discard') {
                const left = d.offers.at(-1).options.filter(c => !me.characters.includes(c) && !d.discarded.includes(c));
                return { type: 'discard', character: pickOf(left) };
            }
            return { type: 'pick', character: pickOf(d.options) };
        }
        case 'keep': {
            const rest = [...view.drawn];
            const cards = [];
            while (cards.length < view.keepCount && rest.length) cards.push(rest.splice(Math.floor(rand() * rest.length), 1)[0]);
            return { type: 'keep', cards };
        }
        case 'graveyard': return { type: 'graveyard', take: me.gold >= 1 && !me.city.some(c => cardType(c) === cardType(view.grave.card)) && rand() < 0.5 };
        case 'turn': return chooseTurn(view, rand, true, true);
        default: return null;
    }
}

export function chooseCommand(game, seat, level = game.players[seat].cpuLevel, search = SEARCH) {
    const view = createGameView(game, seat);
    level = normalizeLevel(level);
    if (level === 'strong' && search) return searchCommand(view, search);
    const rand = cpuRandom(game, seat);
    if (level === 'easy' && rand() >= EASY_SENSIBLE) return chooseRandom(view, rand);
    T = TUN[level === 'strong' ? 'strong' : 'normal'];
    return decide(view, rand);
}

// 見積もりで選ぶ手（ふつうの打ち方。つよいの試し打ちでも使う）
function decide(view, rand) {
    const easy = false;
    switch (view.phase) {
        case 'draft': return chooseDraft(view, rand, easy);
        case 'keep': return { type: 'keep', cards: bestCards(view, view.drawn, view.keepCount, rand, easy) };
        case 'graveyard': return { type: 'graveyard', take: takeFromGrave(view) };
        case 'turn': return chooseTurn(view, rand, easy);
        default: return null;
    }
}

function chooseDraft(view, rand, easy) {
    const me = view.players[view.you];
    const d = view.draft;
    if (d.kind === 'discard') {
        // 2人：相手にとって値打ちの高い役割を伏せる。候補は自分が今見ている残り（最後に見た候補から、選んだ役割を除く）
        const left = d.offers.at(-1).options.filter(c => !me.characters.includes(c) && !d.discarded.includes(c));
        if (easy) return { type: 'discard', character: left[Math.floor(rand() * left.length)] };
        const opponent = view.players.find(p => p.id !== view.you);
        const best = [...left].sort((a, b) => characterValue(view, opponent, b) - characterValue(view, opponent, a))[0];
        return { type: 'discard', character: best };
    }
    const options = d.options;
    const noise = easy ? 3 : T.draftNoise;
    const scored = options.map(c => {
        let v = characterValue(view, me, c, { ownHand: me.hand });
        // 2〜3人：もう1つの役割と組み合わせる（建築家と、収入のある役割の組み合わせなど）
        if (me.characters.includes('architect') && CHARACTERS[c].income) v += 0.5;
        return { c, v: v + rand() * noise };
    });
    scored.sort((a, b) => b.v - a.v);
    return { type: 'pick', character: scored[0].c };
}

// 残す札を n 枚（よい順に1枚ずつ選ぶ）
function bestCards(view, cards, n, rand, easy) {
    const picked = [];
    const rest = [...cards];
    while (picked.length < n && rest.length) {
        const id = bestCard(view, rest, rand, easy);
        picked.push(id);
        rest.splice(rest.indexOf(id), 1);
    }
    return picked;
}

function bestCard(view, cards, rand, easy) {
    const me = view.players[view.you];
    if (easy) {
        const fresh = cards.filter(id => !me.city.some(c => cardType(c) === cardType(id)) && !me.hand.some(h => cardType(h) === cardType(id)));
        return (fresh.length ? fresh : cards)[0];
    }
    const score = (id) => {
        const inHand = me.hand.some(h => cardType(h) === cardType(id));
        const inCity = me.city.some(c => cardType(c) === cardType(id));
        if (inCity) return -10;
        const cost = cardInfo(id).cost;
        // 遠すぎる札は値打ちを下げる（すぐ建てられる札を好む）
        const reach = Math.max(0, cost - me.gold - 2) * T.reachW;
        return districtValue(me, id, null) - reach - (inHand ? 3 : 0);
    };
    return [...cards].sort((a, b) => score(b) - score(a) || a - b)[0];
}

function takeFromGrave(view) {
    const me = view.players[view.you];
    const id = view.grave.card;
    return me.gold >= 1 && !me.city.some(c => cardType(c) === cardType(id));
}

// 今の金で建てる組み合わせのうち、値打ちの合計が一番高いもの（値打ちの高い順に並べる）
export function planBuilds(view, gold = view.players[view.you].gold) {
    const me = view.players[view.you];
    const t = view.turn;
    const limit = t.buildLimit - t.built;
    const cards = useful(me, me.hand);
    let best = { value: 0, cards: [] };
    const search = (start, chosen, spent, types) => {
        if (chosen.length) {
            const value = chosen.reduce((s, id, i) => s + districtValue(me, id, t.character, types.slice(0, i)), 0);
            if (value > best.value) best = { value, cards: [...chosen] };
        }
        if (chosen.length >= limit) return;
        for (let i = start; i < cards.length; i++) {
            const id = cards[i];
            const cost = cardInfo(id).cost;
            if (spent + cost > gold || types.includes(cardType(id))) continue;
            chosen.push(id);
            search(i + 1, chosen, spent + cost, [...types, cardType(id)]);
            chosen.pop();
        }
    };
    search(0, [], 0, []);
    best.cards.sort((a, b) => districtValue(me, b, t.character) - districtValue(me, a, t.character) || a - b);
    return best.cards;
}

function chooseTurn(view, rand, easy, random = false) {
    const me = view.players[view.you];
    const t = view.turn;
    const c = view.choices;
    const others = view.players.filter(p => p.id !== me.id);
    const ability = c.ability;

    // 暗殺者・盗賊・奇術師は、行動の前に能力を使う
    if (ability?.type === 'assassinate') return { type: 'assassinate', character: pickVictim(view, ability.characters, rand, easy, 'kill') };
    if (ability?.type === 'steal') return { type: 'steal', character: pickVictim(view, ability.characters, rand, easy, 'rob') };
    if (ability?.type === 'magic') {
        const magic = chooseMagic(view, ability, rand, easy);
        if (magic) return magic;
    }

    if (c.act) {
        const wanted = useful(me, me.hand);
        if (!c.draw) return { type: 'gold' };
        if (random) return { type: rand() < 0.5 ? 'draw' : 'gold' };
        if (easy) return { type: me.hand.length === 0 || rand() < 0.25 ? 'draw' : 'gold' };
        if (t.character === 'architect') return { type: wanted.length ? 'gold' : 'draw' };
        if (!wanted.length) return { type: 'draw' };
        const cheapest = Math.min(...wanted.map(id => cardInfo(id).cost));
        // 建てたい札が1枚だけで、もう払えるなら、次の札を探す
        if (wanted.length === 1 && me.gold >= cheapest + c.income) return { type: 'draw' };
        return { type: 'gold' };
    }

    // 研究所：建てられない札（都市と同じ名前）を金に換える
    if (c.lab) {
        const dead = me.hand.find(id => me.city.some(x => cardType(x) === cardType(id)));
        if (dead !== undefined) return { type: 'lab', card: dead };
    }

    // 収入と建てる順
    const incomeColor = CHARACTERS[t.character].income;
    if (random) {
        // でたらめ：建てる札・収入・終わりから1つ
        const options = [...c.build.map(card => ({ type: 'build', card })), { type: 'end' }];
        if (c.canIncome && c.income) options.push({ type: 'income' });
        return options[Math.floor(rand() * options.length)];
    }
    if (c.build.length) {
        if (easy) {
            if (c.canIncome && c.income) return { type: 'income' };
            return { type: 'build', card: c.build[0] };
        }
        const now = planBuilds(view);
        // 収入の色の地区を今の金で建てられるなら、先に建てて収入を増やす
        const sameColor = now.find(id => cardInfo(id).color === incomeColor);
        if (c.canIncome && c.income && sameColor === undefined) return { type: 'income' };
        const plan = c.canIncome && sameColor !== undefined ? [sameColor] : now;
        if (plan.length) return { type: 'build', card: plan[0] };
    }
    if (c.canIncome && c.income) return { type: 'income' };

    // 鍛冶屋：手札が乏しく、金に余裕があれば引く
    if (c.smithy && useful(me, me.hand).length <= 1 && me.gold >= (easy ? 2 : T.smithyGold)) return { type: 'smithy' };

    if (ability?.type === 'destroy') {
        const target = chooseDestroy(view, ability.targets, others, rand, easy);
        if (target) return { type: 'destroy', target: target.target, card: target.card };
    }
    return { type: 'end' };
}

// 暗殺者と盗賊の的
function pickVictim(view, characters, rand, easy, mode) {
    const me = view.players[view.you];
    const d = view.draft;
    const candidates = characters.filter(c => !me.characters.includes(c) && !d.faceUp.includes(c) && !d.discarded.includes(c));
    const list = candidates.length ? candidates : characters;
    if (easy) return list[Math.floor(rand() * list.length)];
    const guess = guessHolders(view);
    const scoreOf = (c) => {
        const holders = guess[c] ?? {};
        return Object.entries(holders).reduce((s, [seat, prob]) => {
            if (seat === 'faceDown') return s;
            const p = view.players[Number(seat)];
            const gain = mode === 'rob' ? p.gold + 0.5 : threat(view, p) + characterValue(view, p, c) * 1.5;
            return s + prob * gain;
        }, 0);
    };
    // 並べ替えの中で同じ役割を何度も計算し直さないように、先に1回ずつ出す
    const scores = new Map(list.map(c => [c, scoreOf(c)]));
    return [...list].sort((a, b) => scores.get(b) - scores.get(a) + (rand() - 0.5) * 0.01)[0];
}

function chooseMagic(view, ability, rand, easy) {
    const me = view.players[view.you];
    const wanted = useful(me, me.hand);
    const others = view.players.filter(p => p.id !== me.id);
    const richest = [...others].sort((a, b) => b.handCount - a.handCount || threat(view, b) - threat(view, a))[0];
    if (richest && richest.handCount >= me.hand.length + (easy ? 3 : 2) && wanted.length <= 1) return { type: 'swap', target: richest.id };
    if (!ability.redraw || easy) return null;
    // 建てられない札と、遠すぎる札を引き直す
    const bad = me.hand.filter(id => !wanted.includes(id) || cardInfo(id).cost > me.gold + 5);
    return bad.length ? { type: 'redraw', cards: bad } : null;
}

function chooseDestroy(view, targets, others, rand, easy) {
    const me = view.players[view.you];
    const affordable = targets.filter(x => x.target !== me.id && x.cost <= me.gold);
    if (!affordable.length) return null;
    if (easy) {
        const free = affordable.filter(x => x.cost === 0);
        return free.length && rand() < 0.5 ? free[Math.floor(rand() * free.length)] : null;
    }
    const top = Math.max(...others.map(o => threat(view, o)));
    const scored = affordable.map(x => {
        const o = view.players[x.target];
        const near = view.completeCity - o.city.length <= 2;
        const lead = threat(view, o) >= top - 1;
        const loss = districtPoints(cardType(x.card));
        // 壊したあとに金が残るか（建てる金を使い切らない）
        const value = (near ? 3 : 0) + (lead ? 2 : 0) + loss * 0.5 - x.cost * 1.2;
        return { ...x, value };
    }).sort((a, b) => b.value - a.value || a.cost - b.cost);
    return scored[0].value > T.destroyMin ? scored[0] : null;
}

// ---- つよい：試し打ち ----

// budget：1手の試し打ちで進める操作の数の上限。samples：候補ごとの回数の上限。prior：見積もりで選ぶ手への加点（点）。win：勝ちの加点
export const SEARCH = { budget: 10000, samples: 80, prior: 1, win: 8 };

// オンラインのサーバー用：人の番が来るまで CPU の手を続けて計算するので、量を減らす。budget は CPU の人数で分け合う（1人ぶんは SEARCH まで）
// maxPlayers より多い部屋では、待たせない量の試し打ちは見積もりより弱いので、試し打ちをしない（null。見積もりだけで選ぶ）
export const ONLINE = { budget: 15000, maxPlayers: 5 };
export function onlineSearch(game) {
    if (game.players.length > ONLINE.maxPlayers) return null;
    const cpus = Math.max(1, game.players.filter(p => p.isCPU).length);
    return { ...SEARCH, budget: Math.min(SEARCH.budget, Math.round(ONLINE.budget / cpus)) };
}

// 候補の手ごとに、見えないものを配り直した写しで、ゲームの終わりまで全員が見積もりの打ち方で進め、点差の平均で選ぶ
function searchCommand(view, search = SEARCH) {
    T = TUN.strong;
    // 乱数の種は、見えている情報だけから作る（ゲームの乱数と cpuSalt は使わない）
    const seed = hashSeed(JSON.stringify([view.you, view.round, view.phase, view.crown, view.calling, view.drawn, view.turn, view.draft?.stepIndex, view.draft?.options,
        view.players.map(p => [p.gold, p.handCount, p.hand, p.city, p.characters])]));
    const base = decide(view, createRandom(seed));
    if (!base) return base;
    const list = candidates(view, base);
    if (list.length < 2) return list[0];
    const seeds = createRandom(seed ^ 0x5bd1e995);
    const totals = list.map((_, i) => 0);
    let steps = 0;
    let count = 0;
    while (count < search.samples && (count < 2 || steps < search.budget)) {
        const next = Math.floor(seeds() * 2 ** 32);
        list.forEach((command, i) => {
            // どの候補も、同じ配り・同じ乱数で比べる
            const rand = createRandom(next);
            const copy = imagine(view, rand);
            if (!copy.applyCommand(view.you, command)) {
                totals[i] -= 1000;
                return;
            }
            steps += playOut(copy, rand);
            totals[i] += judge(copy, view.you);
        });
        count += 1;
    }
    const value = (i) => totals[i] / count + (i === 0 ? SEARCH.prior : 0);
    return list[list.reduce((best, _, i) => (value(i) > value(best) ? i : best), 0)];
}

// 調べる手（最初は、見積もりで選ぶ手）
function candidates(view, base) {
    const me = view.players[view.you];
    const list = [base];
    const add = (command) => {
        const key = JSON.stringify(command);
        if (!list.some(c => JSON.stringify(c) === key)) list.push(command);
    };
    if (view.phase === 'draft') {
        const d = view.draft;
        if (d.kind === 'discard') {
            d.offers.at(-1).options.filter(c => !me.characters.includes(c) && !d.discarded.includes(c)).forEach(character => add({ type: 'discard', character }));
        } else {
            d.options.forEach(character => add({ type: 'pick', character }));
        }
    } else if (view.phase === 'keep') {
        const drawn = view.drawn;
        if (view.keepCount === 1) drawn.forEach(id => add({ type: 'keep', cards: [id] }));
        else if (view.keepCount === 2) drawn.forEach((id, i) => drawn.slice(i + 1).forEach(other => add({ type: 'keep', cards: [id, other] })));
    } else if (view.phase === 'graveyard') {
        if (me.gold >= 1) [true, false].forEach(take => add({ type: 'graveyard', take }));
    } else {
        const c = view.choices;
        const d = view.draft;
        if (base.type === 'assassinate' || base.type === 'steal') {
            c.ability.characters.filter(x => !me.characters.includes(x) && !d.faceUp.includes(x) && !d.discarded.includes(x))
                .forEach(character => add({ type: base.type, character }));
        } else if (base.type === 'swap' || base.type === 'redraw') {
            c.ability.swap.forEach(target => add({ type: 'swap', target }));
            add(c.draw ? { type: 'draw' } : { type: 'gold' });
            add({ type: 'gold' });
        } else if (c.act) {
            add({ type: 'gold' });
            if (c.draw) add({ type: 'draw' });
            if (c.ability?.type === 'magic') c.ability.swap.forEach(target => add({ type: 'swap', target }));
        } else {
            c.build.forEach(card => add({ type: 'build', card }));
            if (c.canIncome && c.income) add({ type: 'income' });
            if (c.smithy) add({ type: 'smithy' });
            if (c.ability?.type === 'destroy') {
                c.ability.targets.filter(x => x.target !== me.id && x.cost <= me.gold)
                    .sort((a, b) => districtPoints(cardType(b.card)) - b.cost - (districtPoints(cardType(a.card)) - a.cost) || a.card - b.card)
                    .slice(0, 4)
                    .forEach(x => add({ type: 'destroy', target: x.target, card: x.card }));
            }
            add({ type: 'end' });
        }
    }
    return list;
}

// 試し打ち用の写し。ほかの人の手札・山の並び・明かされていない役割は、ビューから分かる範囲で配り直す
function imagine(view, rand) {
    const you = view.you;
    const me = view.players[you];
    const seen = new Set([...me.hand, ...view.players.flatMap(p => p.city), ...(view.drawn ?? []), ...(view.grave ? [view.grave.card] : [])]);
    const deck = shuffle(Array.from({ length: CARD_COUNT }, (_, i) => i).filter(id => !seen.has(id)), rand);
    const players = view.players.map(p => ({
        id: p.id, name: p.name, isCPU: true, cpuLevel: null, gold: p.gold,
        hand: p.id === you ? [...p.hand] : deck.splice(0, p.handCount),
        city: [...p.city], characters: [...p.characters], hauntedRound: p.hauntedRound, completedAt: p.completedAt
    }));
    const { draft, holder } = imagineRoles(view, players, rand);
    const copy = Object.create(Game.prototype);
    Object.assign(copy, {
        options: {}, random: rand, cpuSalt: 0, deck, players, draft, holder,
        crown: view.crown, round: view.round, phase: view.phase, calling: view.calling,
        revealed: { ...view.revealed }, killed: view.killed, robbed: view.robbed,
        turn: view.turn ? { ...view.turn } : null,
        drawn: view.drawn ? [...view.drawn] : [], keepCount: view.keepCount || 1,
        pendingGrave: view.grave ? { ...view.grave } : null,
        firstComplete: view.firstComplete, finalRound: view.finalRound, scores: null, winner: null,
        commands: [], logs: [], logDropped: 0, events: [], eventSeq: 0, lastError: null,
        emit: () => {}, log: () => {}
    });
    return copy;
}

// ほかの人の役割を、推測の見込みにしたがって割り当てる
function imagineRoles(view, players, rand) {
    const you = view.you;
    const me = players[you];
    const d = view.draft;
    const guess = guessHolders(view);
    const drafting = view.phase === 'draft';
    const offered = !drafting ? [] : d.kind === 'pick' ? d.options : d.offers.at(-1).options.filter(c => !me.characters.includes(c) && !d.discarded.includes(c));
    let unknown = CHARACTER_ORDER.filter(c => !me.characters.includes(c) && !d.faceUp.includes(c) && !d.discarded.includes(c)
        && !offered.includes(c) && view.revealed[c] === undefined);
    const holder = {};
    me.characters.forEach(c => { holder[c] = you; });
    Object.entries(view.revealed).forEach(([c, seat]) => { holder[c] = seat; });
    const perPlayer = view.charsPerPlayer;
    players.filter(p => p.id !== you).forEach(p => {
        const need = drafting
            ? d.steps.slice(0, d.stepIndex).filter(s => s.seat === p.id && s.kind === 'pick').length
            : perPlayer - p.characters.length;
        for (let k = 0; k < need; k++) {
            // 手番では、呼び終わった番号の役割は（殺されたもののほかは）持たれていない
            let pool = drafting ? unknown : unknown.filter(c => CHARACTERS[c].rank > view.calling || c === view.killed);
            if (!pool.length) pool = unknown;
            if (!pool.length) break;
            const weights = pool.map(c => (guess[c]?.[p.id] ?? 0) + 0.02);
            let r = rand() * weights.reduce((s, v) => s + v, 0);
            let i = 0;
            while (i < pool.length - 1 && r >= weights[i]) r -= weights[i++];
            const character = pool[i];
            unknown = unknown.filter(c => c !== character);
            p.characters.push(character);
            holder[character] = p.id;
        }
    });
    const rest = shuffle(unknown, rand);
    let available = [];
    let faceDown = rest;
    if (drafting) {
        const hidden = d.steps.slice(0, d.stepIndex).filter(s => s.seat !== you && s.kind === 'discard').length;
        rest.splice(0, hidden);
        available = [...offered];
        // 7人の最後の人は、伏せた札からも選べる
        if (view.players.length === 7 && d.stepIndex === d.steps.length - 1) faceDown = available.splice(1);
        else faceDown = [...rest, ...d.discarded];
    }
    return {
        holder,
        draft: {
            steps: d.steps, step: d.stepIndex, available, faceDown, faceUp: [...d.faceUp],
            offers: players.map(p => (p.id === you ? d.offers.map(o => ({ ...o })) : [])),
            discarded: players.map(p => (p.id === you ? [...d.discarded] : []))
        }
    };
}

// ゲームの終わりまで、見積もりの打ち方で進める。進めた操作の数を返す
function playOut(copy, rand) {
    let steps = 1;
    while (!copy.isOver() && steps < 600) {
        const seat = copy.actors()[0];
        const command = decide(createGameView(copy, seat), rand);
        if (!(command && copy.applyCommand(seat, command)) && !copy.applyCommand(seat, { type: 'end' }) && !copy.applyCommand(seat, { type: 'gold' })) break;
        copy.commands.length = 0;
        steps += 1;
    }
    return steps;
}

// 試し打ちの結果：相手の一番との点差と、勝ちの加点
function judge(copy, seat) {
    const totals = copy.players.map(p => copy.scoreOf(p.id).total);
    const rival = Math.max(...totals.filter((_, i) => i !== seat));
    return totals[seat] - rival + (copy.winner === seat ? SEARCH.win : 0);
}

// ---- 進める ----

// 答えを待っている CPU
export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 答えを待っている CPU に1手打たせる。思わぬ選択を求められたら、いちばん単純な手で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level, search) {
    if (seat === null) return null;
    let command = null;
    try {
        command = chooseCommand(game, seat, level, search);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return command;
    const view = createGameView(game, seat);
    const fallbacks = [
        { type: 'end' }, { type: 'gold' },
        view.drawn ? { type: 'keep', cards: view.drawn.slice(0, view.keepCount) } : null,
        { type: 'graveyard', take: false },
        view.draft?.options ? { type: 'pick', character: view.draft.options[0] } : null,
        view.draft?.kind === 'discard' ? { type: 'discard', character: view.draft.offers.at(-1).options.find(c => !view.players[seat].characters.includes(c) && !view.draft.discarded.includes(c)) } : null
    ].filter(Boolean);
    for (const fallback of fallbacks) {
        if (game.applyCommand(seat, fallback)) return fallback;
    }
    return null;
}
