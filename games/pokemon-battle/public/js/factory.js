/**
 * バトルファクトリー：借りた6匹で連勝を目指す。勝つと、倒した相手の1匹と入れ替えられる
 * 候補・相手は、挑戦のシードと何戦目かだけで決まる（Math.random は使わない）。対戦は普通の版3の対戦
 * 挑戦の状態 { v, seed, phase, streak, team, battle, picks? }（picks は借りる途中の選び。候補の番号を押した順に持つ。ないものは選びなし）
 *   phase：draft（借りる）→ ready（次の相手）→ battle（対戦中。記録を battle に持つ）→ swap（入れ替え）→ ready … 負けたら over
 * 進める関数は新しい状態を返し、その段階でできないときは null（二度押しで2回進まない）
 */

import { SPECIES, DEFAULT_RULES2, TEAM_SIZE, MOVE_SLOTS2, MOVES, RULES_VERSION, poolOf } from './data.js';
import { ITEMS, ITEM_PICKS } from './traits.js';
import { normalizeTeam } from './game.js';
import { createRandom, shuffle } from './random.js';
import { loadJson, saveJson } from './safe-storage.js';
import { swapOrder } from './team-board.js';

export const RUN_KEY = 'pokemon-battle.factory';
export const BEST_KEY = 'pokemon-battle.factory-best';
export const BOSS_EVERY = 7;
export const CANDIDATES = 12;
export const LONGEST_KEY = 'pokemon-battle.factory-longest';
// 節目の連勝数。4戦目から相手が「つよい」、7戦目と14戦目は強敵
export const MILESTONES = [4, 7, 14];

// 無作為の対戦の勝率で3段に分けたもの。候補は各段から同じ数を出して、強さが片寄らないようにする
export const TIERS = [
    ['tyranitar', 'garchomp', 'lucario', 'milotic', 'lapras', 'rhyperior', 'charizard', 'blastoise', 'metagross', 'magnezone', 'venusaur', 'blaziken'],
    ['excadrill', 'scizor', 'togekiss', 'arcanine', 'gardevoir', 'sylveon', 'greninja', 'dragonite', 'breloom', 'mimikyu', 'mamoswine', 'jolteon'],
    ['gyarados', 'alakazam', 'crobat', 'gengar', 'snorlax', 'weavile', 'machamp', 'golem', 'sceptile', 'skarmory', 'pikachu', 'blissey']
];

export const THEMES = [
    { name: '水辺の一団', types: ['water'] },
    { name: '竜と大地', types: ['dragon', 'ground'] },
    { name: '鋼と岩の壁', types: ['steel', 'rock'] },
    { name: '影の使い手', types: ['ghost', 'dark', 'poison'] },
    { name: '森の住人', types: ['grass', 'fairy', 'normal'] },
    { name: '空の群れ', types: ['flying'] },
    { name: '炎と拳', types: ['fire', 'fighting'] },
    { name: '雷と氷', types: ['electric', 'ice', 'psychic'] }
];

export const mix = (seed, n) => (Math.imul((seed ^ (n * 0x9e3779b9)) >>> 0, 0x85ebca6b) >>> 0);
const rules = () => DEFAULT_RULES2.map(r => ({ ...r }));

// 技は、いつもの4つか、攻撃3つと補助1つの組
function movesOf(id, random) {
    if (random() < 0.6) return [...SPECIES[id].set];
    const pool = poolOf(id, RULES_VERSION);
    const attacks = shuffle(pool.filter(m => MOVES[m].cat !== 'st'), random).slice(0, MOVE_SLOTS2 - 1);
    const rest = shuffle(pool.filter(m => !attacks.includes(m)), random);
    return [...attacks, rest.find(m => MOVES[m].cat === 'st') ?? rest[0]];
}

const member = (id, random) => ({ id, moves: movesOf(id, random), item: ITEM_PICKS[id][random() < 0.5 ? 0 : 1] });

// 持ち物が重ならないようにする（先のポケモンを優先。あとのポケモンは、おすすめから持ち直す）
export function fitItems(members) {
    const used = new Set();
    return members.map(m => {
        const item = [m.item, ...ITEM_PICKS[m.id], ...Object.keys(ITEMS)].find(x => x && !used.has(x));
        used.add(item);
        return { ...m, item };
    });
}

export function candidates(seed) {
    const random = createRandom(mix(seed, 0));
    const ids = TIERS.flatMap(tier => shuffle([...tier], random).slice(0, CANDIDATES / TIERS.length));
    return shuffle(ids, random).map(id => member(id, random));
}

export const isBoss = (n) => n % BOSS_EVERY === 0;

// n 戦目の相手。level は対戦の強さ、ai が 'one' なら1手だけを見る
export function opponent(seed, n) {
    const random = createRandom(mix(seed, n));
    const theme = THEMES[Math.floor(random() * THEMES.length)];
    const boss = isBoss(n);
    // 序盤は上の段を出さない。区切りの相手は上の段を中心にする
    const pool = boss ? [...TIERS[0], ...TIERS[1]] : n <= 2 ? [...TIERS[1], ...TIERS[2]] : TIERS.flat();
    const themed = shuffle(pool.filter(id => SPECIES[id].types.some(t => theme.types.includes(t))), random).slice(0, 4);
    const ids = [...themed, ...shuffle(pool.filter(id => !themed.includes(id)), random)].slice(0, TEAM_SIZE);
    const holds = boss ? TEAM_SIZE : [0, 0, 2, 3, 4, 4][n] ?? TEAM_SIZE;
    const team = fitItems(shuffle(ids, random).map(id => member(id, random)))
        .map((m, i) => ({ ...m, item: i < holds ? m.item : null, rules: rules() }));
    const level = n <= 3 && !boss ? 'normal' : 'strong';
    const ai = n < BOSS_EVERY ? 'one' : null;
    return { n, theme: theme.name, boss, team, level, ai };
}

export const newRun = (seed) => ({ v: 1, seed: seed >>> 0, phase: 'draft', streak: 0, team: [], battle: null });

// 候補の中から6匹を借りる
export function draft(run, picks) {
    if (run?.phase !== 'draft') return null;
    const list = candidates(run.seed);
    if (picks.length !== TEAM_SIZE || new Set(picks).size !== TEAM_SIZE || !picks.every(i => list[i])) return null;
    const { picks: _, ...rest } = run;
    return { ...rest, phase: 'ready', team: fitItems(picks.map(i => list[i])) };
}

// 次の対戦を始める形（コントローラーに渡す）
export function battleSetup(run, name) {
    if (run?.phase !== 'ready') return null;
    const n = run.streak + 1;
    const foe = opponent(run.seed, n);
    return {
        players: [{ name, isCPU: false }, { name: 'あいて', isCPU: true }],
        options: { seed: mix(run.seed, n + 5000), level: foe.level, rules: RULES_VERSION, factory: n, ...(foe.ai ? { ai: foe.ai } : {}) },
        team: run.team.map(m => ({ ...m, rules: rules() })),
        foeTeam: foe.team
    };
}

// 対戦中の記録を残し、決着していれば次の段階へ（1回だけ）
export function settle(run, record, result) {
    if (run?.phase !== 'battle' && run?.phase !== 'ready') return null;
    const n = run.streak + 1;
    if (record.options.factory !== n) return null;
    // やめた挑戦の対戦が、ほかのタブに残っていても、新しい挑戦には数えない
    if (record.options.seed !== undefined && record.options.seed !== mix(run.seed, n + 5000)) return null;
    if (!result) return { ...run, phase: 'battle', battle: record };
    const fought = record.commands?.find(c => c.seat === 1 && c.command?.type === 'team')?.command.team;
    return result.winner === 0
        ? { ...run, phase: 'swap', streak: run.streak + 1, battle: null, foe: fought }
        : { ...run, phase: 'over', battle: null };
}

// run.foe を残す前の版は、この2匹のおすすめの技が違った。その版で入れ替え中に保存した挑戦は、戦ったときの技に読み替える
const OLD_SETS = { gengar: ['shadowball', 'sludgebomb', 'focusblast', 'willowisp'], alakazam: ['psychic', 'shadowball', 'dazzlinggleam', 'recover'] };

// 倒した相手の手持ち（入れ替えの画面と、引き取るポケモン）
export function beaten(run) {
    const saved = normalizeTeam(run.foe, RULES_VERSION);
    if (saved) return saved;
    return opponent(run.seed, run.streak).team.map(m => (OLD_SETS[m.id] && m.moves.join() === SPECIES[m.id].set.join() ? { ...m, moves: [...OLD_SETS[m.id]] } : m));
}

// 倒した相手の foe 番目を、自分の own 番目と入れ替えられるか（同じポケモンは2匹にしない）
export function canSwap(team, own, taken) {
    return !!team[own] && !!taken && !team.some((m, i) => i !== own && m.id === taken.id);
}

// 入れ替えて（own が null ならそのまま）次の相手へ。持ち物が重なれば、来たポケモンが持ち直す
export function swap(run, own = null, foe = null) {
    if (run?.phase !== 'swap') return null;
    if (own === null) return { ...run, phase: 'ready', foe: undefined };
    const taken = beaten(run)[foe];
    if (!canSwap(run.team, own, taken)) return null;
    const others = run.team.filter((_, i) => i !== own);
    const came = { id: taken.id, moves: [...taken.moves], item: taken.item ?? run.team[own].item };
    const fitted = fitItems([...others, came]);
    const team = [...fitted.slice(0, -1)];
    team.splice(own, 0, fitted.at(-1));
    return { ...run, phase: 'ready', team, foe: undefined };
}

// 次の対戦の前に、手持ちの a 番目と b 番目の並びを入れ替える
export function reorder(run, a, b) {
    if (run?.phase !== 'ready' || a === b || !run.team[a] || !run.team[b]) return null;
    return { ...run, team: swapOrder(run.team, a, b) };
}

const validPicks = (picks) => Array.isArray(picks) && picks.length <= TEAM_SIZE && new Set(picks).size === picks.length
    && picks.every(i => Number.isInteger(i) && i >= 0 && i < CANDIDATES);

// 保存した状態を確かめる。壊れていれば null（選びかけだけが壊れていれば、その選びを捨てる）
export function checkRun(saved) {
    if (saved?.v !== 1 || !Number.isInteger(saved.seed) || !Number.isInteger(saved.streak) || saved.streak < 0) return null;
    if (!['draft', 'ready', 'battle', 'swap', 'over'].includes(saved.phase)) return null;
    if (saved.phase !== 'draft' && !normalizeTeam(saved.team?.map?.(m => ({ ...m, rules: rules() })), RULES_VERSION)) return null;
    if (saved.phase === 'battle' && !(Array.isArray(saved.battle?.commands) && saved.battle.options?.factory === saved.streak + 1)) return null;
    if ('picks' in saved && !(saved.phase === 'draft' && validPicks(saved.picks))) {
        const { picks: _, ...rest } = saved;
        return rest;
    }
    return saved;
}

export function loadRun() {
    try {
        return checkRun(loadJson(RUN_KEY, null));
    } catch {
        return null;
    }
}

export const saveRun = (run) => saveJson(RUN_KEY, run);

export function loadBest() {
    try {
        const n = loadJson(BEST_KEY, 0);
        return Number.isInteger(n) && n > 0 ? n : 0;
    } catch {
        return 0;
    }
}

export function recordBest(streak) {
    if (streak > loadBest()) saveJson(BEST_KEY, streak);
}

// 終わった挑戦が、残してある中でいちばん長ければ、手持ちと最後の相手を残す（同じ長さなら新しいほう）
// lost：負けるか引き分けたか（途中でやめたときは、最後の相手を残さない）
export function recordLongest(run, lost) {
    if (run?.phase !== 'over' || run.streak < 1 || run.streak < (loadLongest()?.streak ?? 0)) return;
    const foe = lost ? opponent(run.seed, run.streak + 1) : null;
    saveJson(LONGEST_KEY, {
        v: 1, streak: run.streak,
        team: run.team.map(m => ({ ...m, rules: rules() })),
        foe: foe ? { n: foe.n, theme: foe.theme, ids: foe.team.map(m => m.id) } : null
    });
}

// { streak, team（今は使えなければ null）, foe }。残っていないか、壊れていれば null
export function loadLongest() {
    try {
        const saved = loadJson(LONGEST_KEY, null);
        if (saved?.v !== 1 || !Number.isInteger(saved.streak) || saved.streak < 1) return null;
        const f = saved.foe;
        const foe = f && Number.isInteger(f.n) && typeof f.theme === 'string' && Array.isArray(f.ids) && f.ids.every(id => Object.hasOwn(SPECIES, id))
            ? { n: f.n, theme: f.theme, ids: f.ids } : null;
        return { streak: saved.streak, team: normalizeTeam(saved.team, RULES_VERSION), foe };
    } catch {
        return null;
    }
}
