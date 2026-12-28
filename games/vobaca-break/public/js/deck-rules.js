/**
 * デッキの決まり（DOM に依存しないので、画面・テスト・オンライン対戦のサーバーで同じものを使う）
 * 総合ルール v1.02 の 4-1-2：40枚ちょうど、イベントは8枚まで。同じカード名の枚数と、学校の混ぜ方には制限がない
 * デッキの中身は { カード番号（no）: 枚数 } で持つ。表の並び（札の番号）が変わっても、保存したデッキは読める
 */

import { CARDS, DECKS, deckCards } from './cards.js';

export const DECK_SIZE = 40;
export const MAX_EVENTS = 8;
export const MAX_NAME_LENGTH = 12;
const FILL_COPIES = 4;   // おまかせで足すときの、1種類の目安（決まりではない）

const BY_NO = new Map(CARDS.map(card => [card.no, card]));
export const cardByNo = (no) => BY_NO.get(no) ?? null;

export const totalOf = (cards) => Object.values(cards).reduce((sum, n) => sum + n, 0);
export const eventsOf = (cards) => Object.entries(cards).reduce((sum, [no, n]) => sum + (cardByNo(no)?.event ? n : 0), 0);

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function cleanName(name, fallback = 'デッキ') {
    const text = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f<>&"'`]/g, '').trim() : '';
    return Array.from(text).slice(0, MAX_NAME_LENGTH).join('').trim() || fallback;
}

// 保存してあった中身を読む。表にない番号とおかしな枚数は捨てる（lost は、捨てた種類の数）
export function readCards(saved) {
    const cards = {};
    let lost = 0;
    Object.entries(isPlainObject(saved) ? saved : {}).forEach(([no, count]) => {
        if (BY_NO.has(no) && Number.isInteger(count) && count > 0) cards[no] = Math.min(count, DECK_SIZE);
        else lost++;
    });
    return { cards, lost };
}

// 対局に使えなければ、その理由（いくつでも）。使えれば空
export function deckProblems(cards) {
    if (!isPlainObject(cards)) return ['デッキの形が正しくありません'];
    const entries = Object.entries(cards);
    // 40枚のデッキは40種類まで。大きすぎるデータは、中を見ずに断る
    if (entries.length > DECK_SIZE) return [`デッキは${DECK_SIZE}枚ちょうどです`];
    if (entries.some(([no]) => !BY_NO.has(no))) return ['知らないカードが入っています'];
    if (entries.some(([, count]) => !Number.isInteger(count) || count < 1 || count > DECK_SIZE)) return ['カードの枚数が正しくありません'];
    const problems = [];
    const total = totalOf(cards);
    if (total < DECK_SIZE) problems.push(`あと${DECK_SIZE - total}枚足りません（${DECK_SIZE}枚ちょうど）`);
    if (total > DECK_SIZE) problems.push(`${total - DECK_SIZE}枚多いです（${DECK_SIZE}枚ちょうど）`);
    const events = eventsOf(cards);
    if (events > MAX_EVENTS) problems.push(`イベントは${MAX_EVENTS}枚までです（今は${events}枚）`);
    return problems;
}

export const validateDeck = (cards) => deckProblems(cards)[0] ?? null;

// 札の番号の列にする。保存先でキーの順が変わっても同じ山になるように、カード番号の順に並べる
export const expandDeck = (cards) => Object.keys(cards).sort().flatMap(no => Array(cards[no]).fill(cardByNo(no).code));

// 既製のデッキの中身
export function presetCards(key) {
    const cards = {};
    deckCards(key).forEach(code => { cards[CARDS[code].no] = (cards[CARDS[code].no] ?? 0) + 1; });
    return cards;
}

export const teamName = (team) => DECKS[team]?.short ?? team;

// 足りない分を足した新しい中身を返す（多い分は減らさない）。今いちばん多い学校の札から足す
export function fillDeck(cards, random) {
    const next = { ...cards };
    const teams = {};
    Object.entries(next).forEach(([no, n]) => {
        const team = cardByNo(no)?.team;
        if (team) teams[team] = (teams[team] ?? 0) + n;
    });
    const all = [...new Set(CARDS.map(card => card.team))];
    const main = Object.keys(teams).sort((a, b) => teams[b] - teams[a])[0] ?? all[Math.floor(random() * all.length)];
    const rules = [
        (card) => card.team === main && (next[card.no] ?? 0) < FILL_COPIES,
        (card) => (next[card.no] ?? 0) < FILL_COPIES,
        () => true
    ];
    let total = totalOf(next);
    let events = eventsOf(next);
    for (const allowed of rules) {
        while (total < DECK_SIZE) {
            const pool = CARDS.filter(card => allowed(card) && !(card.event && events >= MAX_EVENTS));
            if (!pool.length) break;
            const card = pool[Math.floor(random() * pool.length)];
            next[card.no] = (next[card.no] ?? 0) + 1;
            total++;
            if (card.event) events++;
        }
    }
    return next;
}

// 枚数の内訳：[見出し, [[名前, 枚数]…]]
export function breakdown(cards) {
    const groups = { 種類: {}, ポジション: {}, 学校: {} };
    const add = (group, key, n) => { groups[group][key] = (groups[group][key] ?? 0) + n; };
    Object.entries(cards).forEach(([no, n]) => {
        const card = cardByNo(no);
        if (!card) return;
        add('種類', card.event ? 'イベント' : 'キャラ', n);
        if (!card.event) add('ポジション', card.position, n);
        add('学校', teamName(card.team), n);
    });
    return Object.entries(groups).map(([title, counts]) => [title, Object.entries(counts)]);
}
