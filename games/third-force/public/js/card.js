/**
 * 通信簿（DOM は使わない）：自分の戦術を、勝ち抜きで開いている相手全員と戦わせて、苦手な順に並べる
 * 本番の3戦とは別のシードを使う。星・しばり・指揮の印には数えない
 */

import { STAGES, isOpen } from './stages.js';
import { loadJson, saveJson } from './safe-storage.js';
import { normalizeTactic } from './rules.js';
import { ENGINE_VERSION } from './battle.js';

export const CARD_KEY = 'thirdforce.card';
export const CARD_MAX = 10; // 覚えておく戦術の名前の数
export const CARD_SEEDS = Array.from({ length: 10 }, (_, i) => 6100001 + i); // 1人あたり、席を入れ替えて 20 戦

export const cardFoes = (progress) => STAGES.filter((s, i) => isOpen(progress, i));

// 全員と1シードずつを、順に回す（途中の成績が、相手によって片寄らないように）
export const cardJobs = (count) => CARD_SEEDS.flatMap((seed) => Array.from({ length: count }, (_, k) => [0, k + 1, [seed]]));

export const emptyTally = () => ({ wins: 0, losses: 0, draws: 0 });

export function addGames(tally, games) {
    for (const g of games) tally[g.result > 0 ? 'wins' : g.result < 0 ? 'losses' : 'draws']++;
    return tally;
}

export const played = (t) => t.wins + t.losses + t.draws;
// 勝率（％）。分けは半分に数える。まだ戦っていなければ null
export const rate = (t) => (played(t) ? Math.round(((t.wins + t.draws / 2) / played(t)) * 100) : null);

// 苦手な順。rows は [{ id, no, tally }]
export const weakestFirst = (rows) => [...rows].sort((a, b) => (rate(a.tally) ?? 101) - (rate(b.tally) ?? 101) || b.tally.losses - a.tally.losses || a.no - b.no);

// 戦術の中身（名前は含めない）。対戦の版が違えば、別の中身として扱う
export function contentOf(tactic) {
    const { name, ...rest } = normalizeTactic(tactic);
    return JSON.stringify([ENGINE_VERSION, rest]);
}

const isTally = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isInteger(n) && n >= 0) && v[0] + v[1] + v[2] > 0;

// 保存した前回の成績の列（新しい順）。壊れた値は捨てる
export function loadCards() {
    const list = loadJson(CARD_KEY, null)?.list;
    if (!Array.isArray(list)) return [];
    return list.filter((c) => c && typeof c.name === 'string' && typeof c.content === 'string' && c.rates && typeof c.rates === 'object').slice(0, CARD_MAX);
}

// 前に同じ名前で調べた成績 { ステージの id: tally }。なければ、または中身が同じなら null
// 「〜の写し」で初めて調べるときは、元の名前の成績と比べる
export function previousOf(name, content) {
    const cards = loadCards();
    const card = cards.find((c) => c.name === name) ?? cards.find((c) => c.name === name.replace(/の写し$/, ''));
    if (!card || card.content === content) return null;
    return Object.fromEntries(Object.entries(card.rates).filter(([, v]) => isTally(v)).map(([id, [wins, losses, draws]]) => [id, { wins, losses, draws }]));
}

export function saveCard(name, content, rows) {
    const rates = Object.fromEntries(rows.map((r) => [r.id, [r.tally.wins, r.tally.losses, r.tally.draws]]));
    saveJson(CARD_KEY, { v: 1, list: [{ name, content, rates }, ...loadCards().filter((c) => c.name !== name)].slice(0, CARD_MAX) });
}
