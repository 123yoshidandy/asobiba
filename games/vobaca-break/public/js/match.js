/**
 * 試合の進め方（総合ルール v1.02）。DOM にもゲームの記録にも依存しない小さな状態と、手を当てる関数
 * CPU の読みでも同じものを使うので、状態は数と配列だけで持ち、cloneMatch で写せる
 *
 * phase：mulligan → serve → （start → block）か（start → draw → receive → toss → attack）
 * wait：今の番の人が決めること。mulligan・mode（ブロックかレシーブか）・enter（登場）・skill（登場したときのスキル）・free（イベント）・look（山札の上を見る）
 * 決めることは、いつも turn の人だけにある
 *
 * 結果の変わらない選択は聞かない：払うガッツの選び方（中身を見る効果がない）、強くするキャラ（その段のキャラだけに意味がある）、山札の下に置く順
 */

import { CARDS, POINT, deckCards, nameOf } from './cards.js';
import { shuffle } from './random.js';

export const HAND_SIZE = 6;
export const SET_CARDS = 2;
export const MAX_BLOCKERS = 3;
export const LOOK_CARDS = 3;
const SEARCH_NAMES = ['灰羽 リエーフ', '犬岡 走'];
const HAIBA = CARDS.find(c => c.skill?.kind === 'join');
const KUROO = '黒尾 鉄朗';

const noEffect = () => ({ attackDown: 0, blockLimit: MAX_BLOCKERS });
const noMods = () => ({ serve: 0, block: 0, receive: 0, toss: 0, attack: 0 });

const createSide = (deck) => ({
    deck, hand: [], sets: [], drop: [], events: [],
    court: { serve: [], block: [], receive: [], toss: [], attack: [] },   // 最後の札がキャラ、ほかはガッツ
    wing: [],            // サイドブロッカー
    next: noEffect()     // 相手のスキルで、次の自分のターンにかかる効果
});

export function createMatch(deckKeys, random, first) {
    const m = {
        // 要素は既製デッキの名前か、札の番号の列（自分で組んだデッキ）
        sides: deckKeys.map(deck => createSide(shuffle(Array.isArray(deck) ? deck.slice() : deckCards(deck), random))),
        first, turn: first, phase: 'mulligan', wait: 'mulligan',
        set: 1, turns: 0,
        op: null,            // { value, from }：相手が受けるオフェンスポイント
        mods: noMods(),      // このターンの間、番の人のキャラにかかる増減
        now: noEffect(),     // このターンにかかっている、相手のスキルの効果
        shut: 0,             // ドシャットの数（0はなし）
        queue: [],           // 使うかを聞いているスキルの札
        look: 0,             // 見ている山札の枚数
        judge: null,         // 直前の判定：{ seat, area, dp, op, ok }
        over: null           // { winner }
    };
    m.sides.forEach(side => draw(side, HAND_SIZE));
    return m;
}

const cloneSide = (s) => ({
    deck: s.deck.slice(), hand: s.hand.slice(), sets: s.sets.slice(), drop: s.drop.slice(), events: s.events.slice(),
    court: { serve: s.court.serve.slice(), block: s.court.block.slice(), receive: s.court.receive.slice(), toss: s.court.toss.slice(), attack: s.court.attack.slice() },
    wing: s.wing.slice(), next: { ...s.next }
});

export const cloneMatch = (m) => ({
    ...m, sides: m.sides.map(cloneSide), op: m.op && { ...m.op }, mods: { ...m.mods }, now: { ...m.now }, queue: m.queue.slice()
});

// 山札がなければ、引けるだけ引く（山札切れの負けはない）
function draw(side, count) {
    const n = Math.min(count, side.deck.length);
    for (let i = 0; i < n; i++) side.hand.push(side.deck.shift());
    return n;
}

export const topOf = (pile) => (pile.length ? pile[pile.length - 1] : null);
export const gutsOf = (side, area) => Math.max(0, side.court[area].length - 1);
export const blockersOf = (side) => [topOf(side.court.block), ...side.wing];

function take(list, code) {
    const at = list.indexOf(code);
    if (at < 0) return false;
    list.splice(at, 1);
    return true;
}

// ガッツを払う（下から）
function payGuts(side, area, count) {
    side.drop.push(...side.court[area].splice(0, count));
}

// ---- できるかどうか ----

export const canEnter = (m, code) => {
    if (code === undefined || POINT[m.phase]?.[code] === null || POINT[m.phase]?.[code] === undefined) return false;
    const { court } = m.sides[m.turn];
    if (m.phase === 'toss') return nameOf(code) !== nameOf(topOf(court.receive));
    if (m.phase === 'attack') return nameOf(code) !== nameOf(topOf(court.toss));
    return true;
};

export const canPlayEvent = (m, code) => CARDS[code].event === true && CARDS[code].timing.includes(m.phase);
export const isSearchTarget = (code) => SEARCH_NAMES.includes(nameOf(code));

// 登場した札のスキルが、今使えるか
export function skillUsable(m, code) {
    const side = m.sides[m.turn];
    const { skill } = CARDS[code];
    if (skill.discard) return side.hand.length >= skill.discard;
    if (skill.kind === 'join') {
        const blockers = blockersOf(side);
        return topOf(side.court.attack) === code && gutsOf(side, 'attack') >= skill.guts
            && !blockers.includes(code) && blockers.length < Math.min(MAX_BLOCKERS, m.now.blockLimit);
    }
    // ガッツは、そのキャラの下の札で払う。サイドブロッカーの下には札がない
    if (topOf(side.court[skill.area]) !== code || gutsOf(side, skill.area) < skill.guts) return false;
    return skill.kind !== 'read' || m.op.value <= 4;
}

function enterError(m, cards) {
    if (!Array.isArray(cards) || !cards.length) return '登場させる札を選んでください';
    const limit = m.phase === 'block' ? Math.min(MAX_BLOCKERS, m.now.blockLimit) : 1;
    if (cards.length > limit) return `登場できるのは${limit}人までです`;
    const left = m.sides[m.turn].hand.slice();
    if (!cards.every(code => Number.isInteger(code) && take(left, code))) return '手札にない札です';
    if (!cards.every(code => canEnter(m, code))) return 'そのキャラは、ここに登場できません';
    if (new Set(cards.map(nameOf)).size !== cards.length) return '同じ名前のキャラは、いっしょにブロックできません';
    return null;
}

// 番の人の手 move が打てなければ、その理由。打てれば null
export function moveError(m, move) {
    const side = m.sides[m.turn];
    if (m.over) return '試合は終わっています';
    if (move.type === 'lost') return ['enter', 'free'].includes(m.wait) ? null : '今はロストできません';
    if (move.type !== ({ free: move.type === 'event' ? 'event' : 'next' }[m.wait] ?? m.wait)) return '今はその操作はできません';
    switch (move.type) {
    case 'mulligan': {
        const left = side.hand.slice();
        return Array.isArray(move.cards) && move.cards.every(code => take(left, code)) ? null : '手札にない札です';
    }
    case 'mode': return ['block', 'receive'].includes(move.mode) ? null : 'ブロックかレシーブを選んでください';
    case 'enter': return enterError(m, move.cards);
    case 'skill': {
        if (typeof move.use !== 'boolean') return '操作が正しくありません';
        if (!move.use || !CARDS[m.queue[0]].skill.discard) return null;
        return side.hand.includes(move.card) ? null : 'ドロップする手札を選んでください';
    }
    case 'event': return side.hand.includes(move.card) && canPlayEvent(m, move.card) ? null : 'そのイベントは、今は使えません';
    case 'look': return move.card === null || (side.deck.slice(0, m.look).includes(move.card) && isSearchTarget(move.card)) ? null : 'その札は加えられません';
    default: return null;
    }
}

// ---- 進める ----

// 手を当てる（moveError が null の手だけ渡す）。say(種類, 中身) で、起きたことを知らせる
export function applyMove(m, move, { random = null, say = () => {} } = {}) {
    const seat = m.turn;
    const side = m.sides[seat];
    switch (move.type) {
    case 'mulligan': return doMulligan(m, move.cards, random, say);
    case 'mode':
        say('mode', { seat, mode: move.mode });
        return move.mode === 'block' ? openEnter(m, 'block') : startReceive(m, say);
    case 'lost':
        say('giveUp', { seat });
        return lose(m, say);
    case 'enter': return doEnter(m, move.cards, say);
    case 'skill': {
        const code = m.queue.shift();
        if (move.use) useSkill(m, code, move.card, say);
        return advance(m, say);
    }
    case 'event':
        take(side.hand, move.card);
        side.events.push(move.card);
        return playEvent(m, move.card, say);
    case 'look': {
        const seen = side.deck.splice(0, m.look);
        m.look = 0;
        if (move.card !== null) {
            take(seen, move.card);
            side.hand.push(move.card);
        }
        side.deck.push(...seen);
        say('found', { seat, card: move.card });
        return advance(m, say);
    }
    default: return resolve(m, say);   // next
    }
}

function doMulligan(m, cards, random, say) {
    const side = m.sides[m.turn];
    if (cards.length) {
        cards.forEach(code => take(side.hand, code));
        side.deck = shuffle([...side.deck, ...cards], random);
        draw(side, HAND_SIZE - side.hand.length);
    }
    say('mulligan', { seat: m.turn, count: cards.length });
    m.turn = 1 - m.turn;
    if (m.turn !== m.first) return;
    m.sides.forEach(s => { s.sets = s.deck.splice(0, SET_CARDS); });
    say('set', { set: 1, seat: m.turn });
    openEnter(m, 'serve');
}

function openEnter(m, phase) {
    m.phase = phase;
    m.wait = 'enter';
}

function startTurn(m, say) {
    const side = m.sides[m.turn];
    m.turns++;
    m.now = side.next;
    side.next = noEffect();
    // サーブとブロックの返球には、ブロックを選べない。ブロックできる手札がなければ、聞かずにレシーブへ
    if (m.op.from === 'attack' && side.hand.some(code => POINT.block[code] !== null)) {
        m.phase = 'start';
        m.wait = 'mode';
    } else startReceive(m, say);
}

function startReceive(m, say) {
    m.phase = 'draw';
    draw(m.sides[m.turn], 1);
    advance(m, say);
}

function doEnter(m, cards, say) {
    const side = m.sides[m.turn];
    cards.forEach(code => take(side.hand, code));
    side.court[m.phase].push(cards[0]);
    if (m.phase === 'block') side.wing = cards.slice(1);
    if (m.phase === 'attack') m.mods.attack -= m.now.attackDown;
    say('enter', { seat: m.turn, area: m.phase, cards });
    m.queue = cards.filter(code => CARDS[code].skill?.area === m.phase && CARDS[code].skill.kind !== 'join');
    if (m.phase === 'block' && topOf(side.court.attack) === HAIBA.code) m.queue.push(HAIBA.code);
    advance(m, say);
}

function useSkill(m, code, discarded, say) {
    const side = m.sides[m.turn];
    const { skill } = CARDS[code];
    if (skill.discard) {
        take(side.hand, discarded);
        side.drop.push(discarded);
    } else payGuts(side, skill.area, skill.guts);
    if (skill.draw || skill.kind === 'read') draw(side, 1);
    if (skill.plus) m.mods[skill.area] += skill.plus;
    if (skill.foeAttack) m.sides[1 - m.turn].next.attackDown += skill.foeAttack;
    if (skill.kind === 'shut') m.shut = skill.op;
    if (skill.kind === 'join') {
        side.court.attack.pop();
        side.wing.push(code);
    }
    say('skill', { seat: m.turn, card: code, discarded: skill.discard ? discarded : null });
}

function playEvent(m, code, say) {
    const side = m.sides[m.turn];
    say('event', { seat: m.turn, card: code });
    draw(side, 1);
    const { kind } = CARDS[code];
    if (kind === 'lookUp') {
        m.mods.receive += 1;
        if (POINT.receive[topOf(side.court.receive)] + m.mods.receive <= 4) m.mods.receive += 1;
    } else if (kind === 'broad') {
        const [toss, attack] = [topOf(side.court.toss), topOf(side.court.attack)];
        if (CARDS[attack].team === 'karasuno') m.mods.attack += 1;
        if (nameOf(toss) === '影山 飛雄' && nameOf(attack) === '日向 翔陽') m.sides[1 - m.turn].next.blockLimit = 1;
    } else if (kind === 'hands') {
        if (m.phase === 'receive') m.mods.receive += 1;
        else if (blockersOf(side).some(c => nameOf(c) === KUROO)) m.mods.block += 1;
    } else if (kind === 'search') {
        m.look = Math.min(LOOK_CARDS, side.deck.length);
        if (m.look) {
            m.wait = 'look';
            return;
        }
    }
    advance(m, say);
}

// 次に決めることまで進める：使えるスキル → 使えるイベント → その段の終わり
function advance(m, say) {
    while (m.queue.length) {
        if (skillUsable(m, m.queue[0])) {
            m.wait = 'skill';
            return;
        }
        m.queue.shift();
    }
    if (m.sides[m.turn].hand.some(code => canPlayEvent(m, code))) {
        m.wait = 'free';
        return;
    }
    resolve(m, say);
}

// 番の人の、今のポイント（登場しているキャラと、このターンの増減）
export function pointOf(m, area = m.phase) {
    const side = m.sides[m.turn];
    if (area === 'block') return blockersOf(side).reduce((sum, code) => sum + POINT.block[code], 0) + m.mods.block;
    return POINT[area][topOf(side.court[area])] + m.mods[area];
}

function resolve(m, say) {
    const seat = m.turn;
    const side = m.sides[seat];
    switch (m.phase) {
    case 'serve': return endTurn(m, { value: pointOf(m), from: 'serve' }, say);
    case 'draw': return openEnter(m, 'receive');
    case 'toss': return openEnter(m, 'attack');
    case 'attack': return endTurn(m, { value: pointOf(m, 'toss') + pointOf(m, 'attack'), from: 'attack' }, say);
    default: {
        const dp = pointOf(m);
        const ok = dp >= m.op.value;
        m.judge = { seat, area: m.phase, dp, op: m.op.value, ok };
        say('judge', m.judge);
        if (!ok) return lose(m, say);
        m.op = null;
        if (m.phase === 'receive') return openEnter(m, 'toss');
        side.drop.push(...side.wing);
        side.wing = [];
        if (m.shut) say('shut', { seat, value: m.shut });
        return endTurn(m, { value: m.shut, from: 'block' }, say);
    }
    }
}

function clearTurn(m) {
    m.mods = noMods();
    m.now = noEffect();
    m.shut = 0;
    m.queue = [];
}

function endTurn(m, op, say) {
    m.op = op;
    say('op', { seat: m.turn, ...op });
    clearTurn(m);
    m.turn = 1 - m.turn;
    startTurn(m, say);
}

// 番の人のロスト。セットカードがなければ負け。あれば、インターバルのあと、相手のサーブで次のセット
function lose(m, say) {
    const seat = m.turn;
    const side = m.sides[seat];
    side.drop.push(...side.wing);
    side.wing = [];
    m.op = null;
    clearTurn(m);
    if (!side.sets.length) {
        m.over = { winner: 1 - seat };
        m.wait = null;
        say('lose', { seat, left: null });
        return;
    }
    m.sides.forEach(s => {
        draw(s, HAND_SIZE - s.hand.length);
        s.next = noEffect();
    });
    side.hand.push(side.sets.shift());
    say('lose', { seat, left: side.sets.length });
    m.turn = 1 - seat;
    m.set++;
    say('set', { set: m.set, seat: m.turn });
    openEnter(m, 'serve');
}

// ---- 打てる手 ----

const unique = (list) => [...new Set(list)];

// ブロックの組（先頭がセンター）。同じ顔ぶれでも、センターが違えば別の手。ブロックを選ぶ前にも使うので、今の段は見ない
export function blockGroups(m) {
    const cards = unique(m.sides[m.turn].hand).filter(code => POINT.block[code] !== null);
    const limit = Math.min(MAX_BLOCKERS, m.now.blockLimit);
    const groups = [];
    cards.forEach(a => {
        groups.push([a]);
        if (limit < 2) return;
        cards.forEach((b, i) => {
            if (b === a) return;
            groups.push([a, b]);
            if (limit < 3) return;
            cards.slice(i + 1).forEach(c => { if (c !== a) groups.push([a, b, c]); });
        });
    });
    return groups;
}

// 番の人の打てる手（引き直しは「戻さない」だけ、ロストは登場できるキャラがいないときも含めて最後に）
export function legalMoves(m) {
    const side = m.sides[m.turn];
    switch (m.wait) {
    case 'mulligan': return [{ type: 'mulligan', cards: [] }];
    case 'mode': return ['receive', 'block'].map(mode => ({ type: 'mode', mode }));
    case 'enter': {
        const groups = m.phase === 'block' ? blockGroups(m) : unique(side.hand).filter(code => canEnter(m, code)).map(code => [code]);
        return [...groups.map(cards => ({ type: 'enter', cards })), { type: 'lost' }];
    }
    case 'skill': {
        const uses = CARDS[m.queue[0]].skill.discard
            ? unique(side.hand).map(card => ({ type: 'skill', use: true, card }))
            : [{ type: 'skill', use: true, card: null }];
        return [...uses, { type: 'skill', use: false, card: null }];
    }
    case 'free': return [...unique(side.hand).filter(code => canPlayEvent(m, code)).map(card => ({ type: 'event', card })), { type: 'next' }];
    case 'look': return [...unique(side.deck.slice(0, m.look)).filter(isSearchTarget).map(card => ({ type: 'look', card })), { type: 'look', card: null }];
    default: return [];
    }
}

