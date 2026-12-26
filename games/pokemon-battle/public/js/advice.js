/**
 * ルールのヒント：1匹の戦術ルールを1つ変えて、勝ちが増える直し方を探す
 * 候補を少ない試合でふるい、残ったものほど多くの試合で比べて1つに絞る。
 * 最後に、選ぶときに使っていないシードで今の編成と同じ対戦をして、偶然の範囲を超えて勝ちが増えたときだけ勧める
 * シードは編成から決まるので、同じ編成・同じ相手なら同じ勧めになる
 */

import { playMatch, teamSig } from './trial.js';
import { CONDITIONS2, ACTIONS5, SKIPPABLE, MAX_RULES } from './data.js';
import { gymById } from './gym.js';

// ふるい分け：{ 試合の数, 次に残す候補の数 }。確かめ：CONFIRM_GAMES 試合
export const STAGES = [{ games: 6, keep: 80 }, { games: 60, keep: 14 }, { games: 300, keep: 1 }];
export const CONFIRM_GAMES = 800;
// 「つよい」のジムは1試合が重いので、候補（条件か行動の片方だけを変える）と試合を減らす。勧める基準は同じ
export const HEAVY = { stages: [{ games: 3, keep: 30 }, { games: 20, keep: 6 }, { games: 100, keep: 1 }], confirm: 300, narrow: true };
export const isHeavy = (gym) => gymById(gym)?.level === 'strong';
const Z = 1.96; // およそ95%
const SLICE = 20; // この試合の数ごとに、途中経過を返す

// 相手が「つよい」は1試合が重いので、「ふつう」を相手に選んで確かめる
export const adviceLevel = (level) => (level === 'strong' ? 'normal' : level);

// 動きが同じになる書き方をそろえる（飛ばされない行動の「常時」より下は使われない。最後の「常時：最も近い敵」は、ないのと同じ）
export function canonical(rules) {
    const cut = rules.findIndex(r => r.cond === 'always' && !SKIPPABLE.includes(r.act));
    const list = cut < 0 ? [...rules] : rules.slice(0, cut + 1);
    const last = list.at(-1);
    if (last?.cond === 'always' && last.act === 'nearest') list.pop();
    return JSON.stringify(list.map(r => [r.cond, r.act]));
}

// ルールを1つ変えた候補。{ slot, type: 'replace'|'add'|'remove'|'swap', at, to?, rules }
// narrow：置き換えは、条件か行動の片方が同じものだけ
export function candidates(team, narrow = false) {
    const all = Object.keys(CONDITIONS2).flatMap(cond => Object.keys(ACTIONS5).map(act => ({ cond, act })));
    const out = [];
    team.forEach(({ rules }, slot) => {
        const seen = new Set([canonical(rules)]);
        const add = (change) => {
            const key = canonical(change.rules);
            if (seen.has(key)) return;
            seen.add(key);
            out.push({ slot, ...change });
        };
        rules.forEach((_, at) => add({ type: 'remove', at, rules: rules.filter((r, i) => i !== at) }));
        for (let at = 0; at < rules.length; at++) {
            for (let to = at + 1; to < rules.length; to++) {
                const list = [...rules];
                [list[at], list[to]] = [list[to], list[at]];
                add({ type: 'swap', at, to, rules: list });
            }
        }
        rules.forEach((old, at) => all.filter(rule => !narrow || rule.cond === old.cond || rule.act === old.act)
            .forEach(rule => add({ type: 'replace', at, rules: rules.map((r, i) => (i === at ? rule : r)) })));
        if (rules.length < MAX_RULES) {
            for (let at = 0; at <= rules.length; at++) all.forEach(rule => add({ type: 'add', at, rules: [...rules.slice(0, at), rule, ...rules.slice(at)] }));
        }
    });
    return out;
}

export const applyChange = (team, change) => team.map((t, i) => (i === change.slot ? { ...t, rules: change.rules.map(r => ({ ...r })) } : t));

// 勝ちが増えたと言えるか。gain：今の編成は勝てず、直すと勝った試合。loss：その逆（同じシードの組で比べる）
export const isBetter = (gain, loss) => gain > loss && (gain - loss - 1) / Math.sqrt(gain + loss) > Z;

function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0) % 100000;
}

export const seedBases = (team, gym) => {
    const h = hash(teamSig(team, 'tactics') + (gym ?? '')) * 1000;
    return { select: 1_000_000 + h, confirm: 200_000_000 + h };
};

function result(team, setup, n) {
    const steps = playMatch(team, setup, n);
    let next = steps.next();
    while (!next.done) next = steps.next();
    const { winner, scores } = next.value.game.result;
    const win = winner === 0 ? 1 : 0;
    // ふるい分けでは、勝ち負けが同じ試合も、残り HP の差で少し比べる
    return { win, score: (winner === null ? 0.5 : win) + (scores[0] - scores[1]) * 0.02 };
}

// { done, total }（試合の数）を yield して、{ change, before, after, level } を返す。見つからなければ change は null
// gym があれば、そのジムの相手に向けて探す（level は使わない）
export function* advise({ team, level, gym, stages, confirm, narrow }) {
    const preset = isHeavy(gym) ? HEAVY : { stages: STAGES, confirm: CONFIRM_GAMES, narrow: false };
    stages ??= preset.stages;
    confirm ??= preset.confirm;
    const used = gym ? gymById(gym).level : adviceLevel(level);
    const seeds = seedBases(team, gym);
    let pool = candidates(team, narrow ?? preset.narrow).map(change => ({ change, team: applyChange(team, change), score: 0, played: 0 }));
    let total = 0;
    let size = pool.length;
    let from = 0;
    for (const { games, keep } of stages) {
        total += size * (games - from) + (games - from);
        size = Math.min(size, keep);
        from = games;
    }
    total += confirm * 2;
    let done = 0;
    const play = function* (t, seedBase, n) {
        const r = result(t, { control: 'tactics', level: used, gym, seedBase }, n);
        if (++done % SLICE === 0) yield { done, total };
        return r;
    };

    const base = [];
    for (const { games, keep } of stages) {
        while (base.length < games) base.push(yield* play(team, seeds.select, base.length));
        for (const c of pool) {
            for (; c.played < games; c.played++) c.score += (yield* play(c.team, seeds.select, c.played)).score - base[c.played].score;
        }
        // 同じ点なら、先に作った候補（小さい変更）を残す（並べ替えは順を保つ）
        pool = pool.filter(c => c.score > 0).sort((a, b) => b.score - a.score).slice(0, keep);
    }

    const best = pool[0];
    const none = { change: null, level: used };
    if (!best) return none;
    let before = 0, after = 0, gain = 0, loss = 0;
    for (let n = 0; n < confirm; n++) {
        const a = (yield* play(team, seeds.confirm, n)).win;
        const b = (yield* play(best.team, seeds.confirm, n)).win;
        before += a;
        after += b;
        if (b > a) gain++;
        if (a > b) loss++;
    }
    if (!isBetter(gain, loss)) return none;
    return { change: best.change, before: { wins: before, games: confirm }, after: { wins: after, games: confirm }, level: used };
}
