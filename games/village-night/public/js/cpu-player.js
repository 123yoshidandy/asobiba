/**
 * 村の夜の CPU
 * 使うのは、その席のビュー（自分の役と自分の占い・護衛の結果、狼なら仲間、公開の発言と投票の記録）だけ。ほかの人の役は見ない
 * 公開の記録から、ひとりずつに「疑いの点」を付けて、話す・投票する・夜の相手を決める
 * - やさしい：名乗りと発言は聞くが、判断のばらつきが大きい。狼はうそをつかず、夜の相手はでたらめ
 * - ふつう：占いの名乗りと結果、自分の知っていることを使う
 * - つよい：名乗りの矛盾、これまでの投票と発言も見る。占いは早めに伝え、狼は占い師をかたって狙いを絞る
 */

import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { createNormalizeLevel, CPU_LEVEL_LABELS } from './cpu-levels.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const PROFILES = {
    // noise：疑いの点に混ぜるばらつき。facts：名乗りと占い結果を聞く割合。history：投票と発言の振り返りを使う
    easy: { level: 'easy', noise: 20, facts: 1, history: false },
    normal: { level: 'normal', noise: 8, facts: 1, history: false },
    strong: { level: 'strong', noise: 1.5, facts: 1, history: true }
};
export const normalizeLevel = createNormalizeLevel();

const isHuman = (game, seat) => !game.players[seat].isCPU;
export const cpuActors = (game) => game.actors().filter(seat => !isHuman(game, seat));

// ---- 公開の記録の読み取り ----

export function publicFacts(view) {
    const says = view.events.filter(e => e.t === 'say');
    const votes = view.events.filter(e => e.t === 'vote');
    const nightLeft = view.players.filter(p => p.left?.by === 'night').map(p => p.id);
    // 占い師を名乗った人 → 伝えた結果
    const seers = new Map();
    const knights = new Set();
    for (const e of says) {
        if (e.kind === 'result' || (e.kind === 'claim' && e.role === 'seer')) {
            if (!seers.has(e.seat)) seers.set(e.seat, []);
            if (e.kind === 'result') seers.get(e.seat).push({ target: e.target, wolf: e.wolf, day: e.day });
        }
        if (e.kind === 'claim' && e.role === 'knight') knights.add(e.seat);
    }
    return { says, votes, nightLeft, seers, knights };
}

// ほかの人の疑いの点（大きいほど人狼らしい）。own：自分だけが知っていること（役・仲間・占い）も使う
export function suspicions(view, profile, { own = true, random = null } = {}) {
    const facts = publicFacts(view);
    const me = own ? view.you : null;
    const role = own ? view.role : null;
    const score = view.players.map(() => 0);
    const hearsFacts = !random || profile.facts >= 1 || random() < profile.facts;

    const liars = new Set();
    // その村にいない役の名乗りは、うそ
    if (view.counts.seer === 0) for (const claimer of facts.seers.keys()) if (claimer !== me) { liars.add(claimer); score[claimer] += 45; }
    if (hearsFacts && view.counts.seer > 0) {
        for (const [claimer, results] of facts.seers) {
            if (claimer === me) continue;
            const seen = new Map();
            let lie = role === 'seer';
            for (const r of results) {
                if (r.wolf && (facts.nightLeft.includes(r.target) || (r.target === me && role !== 'wolf'))) lie = true;
                if (seen.has(r.target) && seen.get(r.target) !== r.wolf) lie = true;
                seen.set(r.target, r.wolf);
            }
            if (lie) liars.add(claimer);
        }
        const honest = [...facts.seers.keys()].filter(c => !liars.has(c));
        for (const [claimer, results] of facts.seers) {
            if (claimer === me) continue;
            if (liars.has(claimer)) { score[claimer] += 45; continue; }
            // 夜に村を去った名乗りは、本物とみなす
            const gone = facts.nightLeft.includes(claimer);
            const trust = gone ? 1 : 1 / Math.max(1, honest.filter(c => !facts.nightLeft.includes(c)).length);
            for (const r of results) score[r.target] += r.wolf ? 34 * trust : -22 * trust;
            score[claimer] += honest.length > 1 ? 4 : -12;
        }
        for (const claimer of facts.knights) {
            if (claimer === me) continue;
            score[claimer] += role === 'knight' ? 45 : facts.knights.size > 1 ? 4 : -8;
        }
    }

    // 発言：怪しいと言われた人が少し上がり、信じると言われた人が少し下がる。疑わしい人の言葉は軽く聞く
    const base = [...score];
    for (const e of facts.says) {
        if (e.target === undefined || e.kind === 'result' || e.seat === me) continue;
        const weight = profile.history ? Math.max(0.2, 1 - Math.max(0, base[e.seat]) / 40) : 1;
        score[e.target] += (e.kind === 'suspect' ? 2 : -1.4) * weight;
    }

    if (profile.history) {
        // 夜に村を去った人（人狼ではない）を疑っていた人・投票した人は、少し怪しい
        for (const e of facts.says) if (e.kind === 'suspect' && facts.nightLeft.includes(e.target)) score[e.seat] += 1.5;
        for (const vote of facts.votes) {
            for (const [voter, target] of vote.votes) {
                if (facts.nightLeft.includes(target)) score[voter] += 3;
                // 名乗りで人狼とされた人に入れなかった人は怪しく、入れた人は信じやすい
                score[voter] -= Math.max(-6, Math.min(6, base[target] / 8));
            }
        }
    }

    // 自分だけが確かに知っていること
    if (role === 'seer') for (const r of view.seen) score[r.target] += r.wolf ? 200 : -200;
    for (const id of facts.nightLeft) score[id] -= 100;
    return { score, liars, facts };
}

const best = (ids, value) => ids.reduce((top, id) => (top === null || value(id) > value(top) ? id : top), null);
const pick = (random, list) => list[Math.floor(random() * list.length)];

// 今日、自分を怪しいと言った人の数
const accusers = (view) => new Set(view.events.filter(e => e.t === 'say' && e.day === view.day && e.kind === 'suspect' && e.target === view.you).map(e => e.seat)).size;

const others = (view) => view.players.filter(p => p.alive && p.id !== view.you).map(p => p.id);
const partners = (view) => view.players.filter(p => view.role === 'wolf' && p.role === 'wolf' && p.id !== view.you).map(p => p.id);

// 狼から見た、村で怪しまれている度合い（公開の記録だけで付けた点）
const publicScore = (view, profile) => suspicions(view, profile, { own: false }).score;

// ---- 話す ----

function seerSpeech(view, profile, facts) {
    const mine = facts.seers.get(view.you);
    const told = new Set((mine ?? []).map(r => r.target));
    const alive = (id) => view.players[id].alive;
    const news = view.seen.filter(r => !told.has(r.target) && alive(r.target));
    const wolfNews = news.find(r => r.wolf);
    const rival = [...facts.seers.keys()].some(c => c !== view.you);
    const early = profile.level === 'strong' ? view.day >= 2 : view.day >= 3;
    if (!mine && !(wolfNews || rival || early || accusers(view) >= 2)) return null;
    const result = wolfNews ?? news.at(-1);
    if (result) return { type: 'say', kind: 'result', target: result.target, wolf: result.wolf };
    return mine ? null : { type: 'say', kind: 'claim', role: 'seer' };
}

// 狼が占い師をかたる。仲間がもう名乗っていたら、かたらない
function fakeSpeech(view, profile, facts, random) {
    if (profile.level === 'easy' || view.round !== 1 || view.counts.seer === 0) return null;
    const mates = partners(view);
    if (mates.some(id => facts.seers.has(id))) return null;
    const mine = facts.seers.get(view.you);
    const claimers = [...facts.seers.keys()].filter(c => c !== view.you && view.players[c].alive);
    if (!mine) {
        const chance = profile.level === 'strong' ? (claimers.length === 1 ? 0.8 : view.day >= 2 ? 0.2 : 0.08) : (claimers.length === 1 ? 0.45 : 0.1);
        if (random() >= chance) return null;
    }
    if (mine?.some(r => r.day === view.day)) return null;
    const told = new Set((mine ?? []).map(r => r.target));
    const free = others(view).filter(id => !told.has(id) && !mates.includes(id));
    if (!free.length) return null;
    const score = publicScore(view, profile);
    // 本物らしい名乗りがいれば、その人を人狼だと言う。なければ、ときどき怪しまれている人を人狼だと言う
    const rival = claimers.find(c => free.includes(c));
    if (rival !== undefined) return { type: 'say', kind: 'result', target: rival, wolf: true };
    const wolf = random() < 0.4;
    const target = wolf ? best(free, id => score[id] + random() * 3) : pick(random, free);
    return { type: 'say', kind: 'result', target, wolf };
}

function speak(view, profile, random) {
    const { score, facts } = suspicions(view, profile, { random });
    const ids = others(view);
    const saidClaim = view.events.some(e => e.t === 'say' && e.seat === view.you && e.kind === 'claim');
    if (view.role === 'seer') {
        const speech = seerSpeech(view, profile, facts);
        if (speech && (profile.level !== 'easy' || random() < 0.4)) return speech;
    }
    if (view.role === 'wolf') {
        const speech = fakeSpeech(view, profile, facts, random);
        if (speech) return speech;
    }
    if (view.role === 'knight' && !saidClaim && profile.level !== 'easy' && accusers(view) >= 2) return { type: 'say', kind: 'claim', role: 'knight' };
    if (accusers(view) >= 2 && !saidClaim && !facts.seers.has(view.you) && random() < 0.5) return { type: 'say', kind: 'claim', role: 'villager' };

    const mates = partners(view);
    const open = ids.filter(id => !mates.includes(id));
    // 狼は、村で怪しまれている人（仲間以外）に乗る
    const value = view.role === 'wolf' ? publicScore(view, profile) : score;
    const noisy = view.players.map((_, id) => value[id] + random() * profile.noise);
    const top = best(open, id => noisy[id]);
    const low = best(ids, id => -noisy[id]);
    const roll = random();
    if (view.round > 1 && roll < 0.2 && low !== null && low !== top && value[low] < -5) return { type: 'say', kind: 'trust', target: low };
    if (top === null || (roll > 0.92 && profile.level !== 'strong')) return { type: 'say', kind: 'pass' };
    return { type: 'say', kind: 'suspect', target: top };
}

// ---- 投票 ----

function vote(view, profile, random) {
    const ids = view.targets;
    const mates = partners(view);
    if (view.role === 'wolf') {
        const score = publicScore(view, profile);
        const open = ids.filter(id => !mates.includes(id));
        const list = open.length ? open : ids;
        return best(list, id => score[id] + random() * profile.noise);
    }
    const { score } = suspicions(view, profile, { random });
    // つよい村人は、同じ記録から同じ相手に票が集まるように、ばらつきを小さくする
    return best(ids, id => score[id] + random() * profile.noise);
}

// ---- 夜 ----

function night(view, profile, random) {
    const ids = view.targets;
    if (profile.level === 'easy' || view.role === 'villager') return pick(random, ids);
    const { score, facts, liars } = suspicions(view, profile, { random });
    const claimers = [...facts.seers.keys()].filter(c => ids.includes(c) && !liars.has(c));
    if (view.role === 'seer') {
        const checked = new Set(view.seen.map(r => r.target));
        const fresh = ids.filter(id => !checked.has(id));
        const list = fresh.length ? fresh : ids;
        return best(list, id => score[id] + random() * (profile.level === 'strong' ? 4 : 30));
    }
    if (view.role === 'knight') {
        if (claimers.length && random() < (profile.level === 'strong' ? 0.9 : 0.6)) return best(claimers, id => -score[id]);
        return profile.level === 'strong' ? best(ids, id => -score[id] + random() * 4) : pick(random, ids);
    }
    // 狼（最初の夜は、何を選んでも動かない）。仲間と同じ相手になるように、つよいは公開の記録だけで決める
    const open = publicScore(view, profile);
    const named = [...facts.seers.keys(), ...facts.knights].filter(id => ids.includes(id));
    if (profile.level === 'strong') {
        const guarded = view.day % 2 === 0;
        if (named.length && (view.counts.knight === 0 || guarded)) return best(named, id => -open[id]);
        const plain = ids.filter(id => !named.includes(id));
        return best(plain.length ? plain : ids, id => -open[id]);
    }
    if (named.length && random() < 0.5) return pick(random, named);
    return pick(random, ids);
}

/** ビューから、次の操作を決める。自分の番でなければ null */
export function decide(view, level = 'normal', random = null) {
    if (view.phase === 'end' || view.you === null || !view.myTurn) return null;
    const profile = PROFILES[normalizeLevel(level)];
    // 同じ記録なら、同じ手になる（ヒントの揺れをなくす）
    const rng = random ?? createRandom(hashSeed(`${view.you}:${view.day}:${view.phase}:${view.round}:${view.events.length}`));
    if (view.phase === 'talk') return speak(view, profile, rng);
    if (view.phase === 'vote') return { type: 'vote', target: vote(view, profile, rng) };
    return { type: 'night', target: night(view, profile, rng) };
}

/** おすすめ（つよいと同じ考え方） */
export function suggest(game, seat) {
    return decide(createGameView(game, seat), 'strong');
}

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined || !game.actors().includes(seat)) return false;
    const view = createGameView(game, seat);
    // 判断の揺れは、ゲームの乱数とは別に作る（記録の再現がずれないように）
    const random = createRandom(hashSeed(`${game.options.seed}:${game.commands.length}:${seat}`));
    let command = null;
    try {
        command = decide(view, profile.level, random);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 万一断られたら、必ず通る操作で進める
    const fallback = game.phase === 'talk' ? { type: 'say', kind: 'pass' } : { type: game.phase === 'vote' ? 'vote' : 'night', target: game.targets(seat)[0] };
    return game.applyCommand(seat, fallback);
}
