/**
 * ジムの相手に合わせて、1匹の入れ替えを探す。並び順の探し方（order.js）と同じで、
 * 少ない試合で候補を絞り、選ぶのに使っていないシードで確かめてから勧める
 */

import { gymById } from './gym.js';
import { SPECIES, SPECIES_IDS, MOVES, TEAM_SIZE, START_RULES, effectiveness } from './data.js';
import { ITEMS, ITEM_PICKS } from './traits.js';
import { brokenBind } from './bind.js';
import { winsMatch, isBetter, CHECK_GAMES } from './order.js';

export const SPECIES_POOL = 16;          // 相手との相性で、試すポケモンを絞る
export const ROUNDS = [
    { keep: 20, games: 4 },
    { keep: 5, games: 12 },
    { keep: 1, games: 32 }
];
const PICK_SEED = 8_200_000;
const CHECK_SEED = 8_600_000;

const attacks = (moves) => moves.map(m => MOVES[m]).filter(m => m.cat !== 'st');
// 技（の集まり）が相手に与える、いちばん大きい倍率（自分のタイプの技は1.5倍）
const hit = (from, moves, to) => Math.max(0, ...attacks(moves).map(m => effectiveness(m.type, SPECIES[to].types) * (SPECIES[from].types.includes(m.type) ? 1.5 : 1)));
const power = (id) => SPECIES[id].base.reduce((a, b) => a + b, 0);

// 相手の6匹に、当てやすく受けにくい順（同じ点なら表の順）
export function rankSpecies(foes, ids = SPECIES_IDS) {
    const score = (id) => foes.reduce((sum, f) => sum + hit(id, SPECIES[id].set, f.id) - hit(f.id, f.moves, id), (power(id) - 500) / 50);
    return ids.map((id, at) => ({ id, at, score: score(id) })).sort((a, b) => b.score - a.score || a.at - b.at).map(x => x.id);
}

// 手持ちの slot 番目を id に替えた編成。技はおすすめ、持ち物はおすすめのうち空いているもの（なければ外れる1匹のもの）、
// 戦術ルールは外れる1匹のものを引き継ぐ
export function swapMember(team, slot, id) {
    const used = new Set(team.filter((_, i) => i !== slot).map(t => t.item));
    const item = ITEM_PICKS[id].find(x => !used.has(x)) ?? team[slot].item ?? Object.keys(ITEMS).find(x => !used.has(x));
    const member = { id, moves: [...SPECIES[id].set], rules: team[slot].rules.map(r => ({ ...r })), item };
    return team.map((t, i) => (i === slot ? member : t));
}

// 候補：{ slot, team }。今の編成がしばりを守っていれば、守れるものだけ
export function candidateSwaps(team, gym, pool = SPECIES_POOL) {
    const mine = new Set(team.map(t => t.id));
    const ids = rankSpecies(gymById(gym).team, SPECIES_IDS.filter(id => !mine.has(id))).slice(0, pool);
    const bound = !brokenBind(gym, team).length;
    return ids.flatMap(id => Array.from({ length: TEAM_SIZE }, (_, slot) => ({ slot, team: swapMember(team, slot, id) })))
        .filter(c => !bound || !brokenBind(gym, c.team).length);
}

const total = (count) => {
    let left = count, sum = CHECK_GAMES * 2;
    for (const { keep, games } of ROUNDS) {
        sum += left * games;
        left = Math.min(left, keep);
    }
    return sum;
};

/**
 * setup: { team, control, gym }。yield するのは { done, total }
 * 戻り値：{ swap, better, before, after, games, bound }。swap は { slot, team } か null
 */
export function* findSwap({ team, control, gym }) {
    let list = candidateSwaps(team, gym).map((c, at) => ({ ...c, at, wins: 0 }));
    const bound = !brokenBind(gym, team).length;
    const all = total(list.length);
    let done = 0;
    let played = 0;
    const won = (t, seedBase, n) => {
        done++;
        return winsMatch(t, { control, gym, seedBase }, n);
    };
    for (const { keep, games } of ROUNDS) {
        for (const entry of list) {
            for (let n = played; n < played + games; n++) {
                entry.wins += won(entry.team, PICK_SEED, n);
                yield { done, total: all };
            }
        }
        played += games;
        list = list.sort((a, b) => b.wins - a.wins || a.at - b.at).slice(0, keep);
    }
    const best = list[0];
    if (!best) return { swap: null, better: false, before: null, after: null, games: CHECK_GAMES, bound };
    const before = [], after = [];
    for (let n = 0; n < CHECK_GAMES; n++) {
        before.push(won(team, CHECK_SEED, n));
        after.push(won(best.team, CHECK_SEED, n));
        yield { done, total: all };
    }
    const count = (list) => list.filter(Boolean).length;
    return { swap: { slot: best.slot, team: best.team }, better: isBetter(before, after), before: count(before), after: count(after), games: CHECK_GAMES, bound };
}
