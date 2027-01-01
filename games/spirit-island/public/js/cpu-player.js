/**
 * CPU の精霊（協力の仲間）と、ヒントのおすすめの手
 * DOM にもゲームの乱数にも依存しない。同じ局面からは、いつも同じ手を選ぶ
 * 成長と存在の置き場は目安の点数で、カードの使い方と力の対象は、盤面の写しで試して良さ（evaluate）で選ぶ
 * 良さは、次の荒らしと建設を写しの上で本物のルールで起こしてから測る。遅い力は、このターンの侵略者フェイズのあとの盤面で測る
 */

import { SPIRITS, CARD, INVADER_DAMAGE, ELEMENTS } from './data.js';
import {
    availablePowers, powerTargets, powerInfo, usePower, applyPower, landsInRange, presenceSources, energyValue, cardPlays,
    matchesCard, isSacred, innateLevel, elementsOf, meets, silent, presenceTotal, topology, ravage, build, terrorLevel
} from './rules.js';

const INV_VALUE = { E: 1, T: 2.6, C: 4 };
// 判断の重み（CPU どうしの勝率を見比べて決めた値。scripts/cpu-match.mjs）
// 前半は盤面の良さ（evaluate）、後半は成長・存在・カードの選び方
// plans・look：ターンの終わりまで試す、カードの組み合わせと力の手の数（読みの打ち切りは数で決める）
// reclaimAt：使えるカードがこの枚数以下なら捨て札を戻す。placeReach：力の届く侵略者の土地が増える置き場を選ぶ重み
// majorEnergy：毎ターンのエネルギーがこれ以上なら大いなる力を取る
export const TUNING = {
    explorer: 2, town: 2.6, city: 4, remain: 0.9, occupied: 1, landBlight: 3, dahan: 1.2, presence: 0.24,
    nextRavage: 5.25, nextCascade: 2, nextPresence: 1, blightPool: 18.38, flippedPool: 2.4, lastBlight: 4,
    fear: 0.29, fearCard: 2, energy: 0.4, destroyed: 1.5,
    energyCost: 0.09, presenceTurns: 3, growPresence: 4, growPresenceLate: 2.2, growPower: 1.6, growEnergy: 0.8,
    cardTrack: 0, range0: 1.2, placeThreat: 0.25, majorEnergy: 4, plans: 10, look: 12, placeReach: 4,
    reclaimBase: 5, building: 0.42, reclaimAt: 3, cardDamage: 0.9, cardDestroy: 2.9, cardFear: 0.8, cardBlight: 0.3, cardFast: 1.1,
    // 精霊ごとの、成長の選び方（3通り）とカードの列への寄せ
    bias: { river: [0.42, 0, -0.01, 0], earth: [0, 0, 0, 0], lightning: [0.89, 2.38, -1.44, -1.19], shadows: [2.53, 0, 0.49, 3.24] }
};

// 状態の写し（CPU の先読み用。structuredClone より速い）
// 先読みは写しをたくさん作るので、項目を並べて書く（広げて写す `...` は遅い）。状態に項目を足したら、ここにも足す
export function cloneState(s) {
    const lands = new Array(s.lands.length);
    for (let i = 0; i < lands.length; i++) {
        const L = s.lands[i];
        const inv = new Array(L.inv.length);
        for (let j = 0; j < inv.length; j++) inv[j] = { k: L.inv[j].k, hp: L.inv[j].hp };
        // 印はたいてい空なので、あるときだけ写す
        const flags = {};
        for (const key in L.flags) flags[key] = L.flags[key];
        lands[i] = {
            id: L.id, board: L.board, num: L.num, terrain: L.terrain, coastal: L.coastal, adj: L.adj,
            inv, dahan: L.dahan.slice(), blight: L.blight, presence: L.presence.slice(), defend: L.defend, flags
        };
    }
    const spirits = s.spirits.map(sp => ({
        key: sp.key, seat: sp.seat, energy: sp.energy,
        hand: sp.hand.slice(), discard: sp.discard.slice(), played: sp.played.slice(), forgotten: sp.forgotten, used: sp.used.slice(),
        energyIdx: sp.energyIdx, cardIdx: sp.cardIdx, destroyed: sp.destroyed, swift: sp.swift, swiftUsed: sp.swiftUsed,
        repeat: sp.repeat ? { cost: sp.repeat.cost, used: sp.repeat.used } : null,
        step: sp.step, queue: sp.queue, prompt: sp.prompt, done: sp.done, growthChoice: sp.growthChoice
    }));
    return {
        n: s.n, level: s.level, rules: s.rules, lands, spirits, phase: s.phase, turn: s.turn,
        invader: { deck: s.invader.deck, ravage: s.invader.ravage, build: s.invader.build, explored: s.invader.explored, discard: s.invader.discard },
        fear: {
            pool: s.fear.pool, gen: s.fear.gen, earned: s.fear.earned.slice(), deck: s.fear.deck.slice(),
            earnedCount: s.fear.earnedCount, resolved: s.fear.resolved, total: s.fear.total
        },
        blight: { pool: s.blight.pool, flipped: s.blight.flipped },
        minor: s.minor, major: s.major,
        turnFlags: { ...s.turnFlags }, result: s.result
    };
}

// 盤面の良さ（大きいほど精霊に良い）
// 次の荒らしと建設を、本物のルールで写しの上に起こしてから測る（隠れた山はのぞかない。探検は先が分からないので起こさない）
// 遅い力のフェイズでは、次の荒らしまでにターンが終わるので、今の防御と印を消してから起こす
export const evaluate = (s) => judge(s.result ? s : cloneState(s));

// evaluate と同じ。渡した写しを書き換える（使い捨ての写しを、もう一度写さない）
function judge(t) {
    if (t.result) return staticEval(t);
    if (t.phase === 'slow') {
        t.lands.forEach(L => { L.defend = 0; L.flags = {}; });
        t.turnFlags = {};
    }
    const ctx = silent(t);
    if (t.invader.ravage) ravage(ctx, t.invader.ravage);
    if (!t.result && t.invader.build) build(ctx, t.invader.build);
    return staticEval(t);
}

function staticEval(s) {
    const w = TUNING;
    let score = s.result ? (s.result.won ? 500 : -500) : 0;
    const tl = terrorLevel(s);
    const next = s.invader.build;
    for (const L of s.lands) {
        let strength = 0;
        for (const p of L.inv) {
            strength += INVADER_DAMAGE[p.k];
            score -= p.k === 'E' ? w.explorer : p.k === 'T' ? w.town : w.city;
            // 勝ちの条件に残っている侵略者
            if (tl === 1 || (tl === 2 ? p.k !== 'E' : p.k === 'C')) score -= w.remain;
        }
        score -= L.blight * w.landBlight;
        score += L.dahan.length * w.dahan;
        score += presenceTotal(L) * w.presence;
        if (!L.inv.length) continue;
        // 侵略者のいる土地は、建設と荒らしが続く
        score -= w.occupied;
        if (L.inv.some(p => p.k !== 'E')) score -= w.building;
        // 建設のカードの土地は、次のターンに荒らされる
        if (matchesCard(s, L, next)) {
            const vitality = s.spirits.some((sp, seat) => sp.key === 'earth' && isSacred(s, seat, L)) ? 3 : 0;
            if (strength - vitality >= 2) score -= w.nextRavage + (L.blight ? w.nextCascade : 0) + presenceTotal(L) * w.nextPresence;
        }
    }
    // 荒廃の残りは、尽きかけるほど重い
    score += s.blight.pool * (s.blight.flipped ? w.flippedPool : w.blightPool);
    if (s.blight.flipped) score -= (w.lastBlight * s.n * 4) / (s.blight.pool + 1);
    score += (s.fear.earnedCount * s.fear.pool + s.fear.gen) * w.fear + s.fear.earnedCount * w.fearCard;
    for (const sp of s.spirits) score += sp.energy * w.energy - sp.destroyed * w.destroyed;
    return score;
}

// 対象を試す土地を絞る（何も起きない土地は試さない）
function interesting(s, id) {
    const L = s.lands[id];
    if (L.inv.length || L.dahan.length || L.blight) return true;
    return L.adj.some(a => s.lands[a].inv.length || s.lands[a].dahan.length);
}

// 力の手の候補 { command, gain }
export function powerMoves(s, seat) {
    // 今の良さは、試す手があるときだけ測る
    let base;
    const before = () => (base ??= evaluate(s));
    const moves = [];
    availablePowers(s, seat).forEach(({ power, swift }) => {
        const info = powerInfo(s, seat, power);
        const targets = powerTargets(s, seat, power);
        if (info.target === 'spirit') {
            targets.forEach(({ spirit }) => {
                const t = cloneState(s);
                const command = { type: 'power', power, spirit };
                applyPower(silent(t), seat, command, info, swift);
                moves.push({ command, swift, gain: judge(t) - before() + spiritBonus(s, seat, info, spirit) });
            });
            return;
        }
        const lands = targets.filter(t => interesting(s, t.land));
        (lands.length ? lands : targets.slice(0, 1)).forEach(({ land, extra }) => {
            const L = s.lands[land];
            const dests = info.push && (L.inv.length || L.dahan.length) ? L.adj : [undefined];
            dests.forEach(dest => {
                const t = cloneState(s);
                const command = { type: 'power', power, land, ...(dest !== undefined ? { dest } : {}) };
                applyPower(silent(t), seat, command, info, swift, extra);
                moves.push({ command, swift, extra, gain: judge(t) - before() });
            });
        });
    });
    return moves;
}

// 盤面に出ない効果（遅い力を速く使える・くり返し）の目安
function spiritBonus(s, seat, info, spirit) {
    if (info.id === 'lboon') {
        if (s.phase !== 'fast') return 0;
        const slowLeft = s.spirits[spirit].played.filter(id => CARD[id].speed === 'slow' && !s.spirits[spirit].used.includes(`c:${id}`)).length;
        return Math.min(2, slowLeft) * 0.8;
    }
    if (info.id === 'gift') {
        const sp = s.spirits[spirit];
        return sp.played.length ? 0.6 + (spirit === seat ? 0 : 0.2) : 0;
    }
    return 0;
}

const better = (a, b) => (b === null || a.gain > b.gain + 1e-9 ? a : b);

// 成長の選び方：手札が尽きそうなら取り戻し、序盤は存在を増やし、手札が少なければカードを得る
function growthScore(s, seat, parts) {
    const sp = s.spirits[seat];
    const usable = sp.hand.filter(id => CARD[id].cost <= sp.energy + energyValue(s, seat) + 2).length;
    const count = (p) => parts.filter(x => x.startsWith(p)).length;
    const canPlace = presenceSources(s, seat).length > 0;
    let score = 0;
    if (parts.includes('reclaim')) score += usable <= TUNING.reclaimAt && sp.discard.length >= 2 ? TUNING.reclaimBase : sp.discard.length * 0.5 - 2;
    // 範囲0の存在は今いる土地に重ねるだけで、届く土地が広がらない
    parts.filter(p => p.startsWith('presence')).forEach(p => {
        const reach = Number(p.slice(8)) === 0 ? TUNING.range0 : 1;
        score += canPlace ? (s.turn <= TUNING.presenceTurns ? TUNING.growPresence : TUNING.growPresenceLate) * reach : 0;
    });
    score += count('power') * (sp.hand.length + sp.discard.length < 5 ? 3 : TUNING.growPower);
    parts.filter(p => p.startsWith('energy')).forEach(p => { score += Number(p.slice(6)) * TUNING.growEnergy; });
    return score;
}

function presenceMove(s, seat, range) {
    const sp = s.spirits[seat];
    const def = SPIRITS[sp.key];
    const sources = presenceSources(s, seat);
    let track = 'destroyed';
    const tracks = sources.filter(x => x !== 'destroyed');
    if (tracks.length) {
        const plays = cardPlays(s, seat);
        const gainE = tracks.includes('energy') ? def.energy[sp.energyIdx] - energyValue(s, seat) + (energyValue(s, seat) <= 2 ? 0.8 : 0) : -99;
        const nextC = def.cards[sp.cardIdx];
        // エネルギーが余っているなら、使えるカードの枚数を増やす方へ
        const spare = Math.max(0, sp.energy + energyValue(s, seat) - plays * 2);
        const gainC = tracks.includes('cards') ? (nextC === 'R' ? 0.7 : (nextC - plays) * 1.3) + (sp.hand.length > plays ? 0.4 : 0) + Math.min(3, spare / 2) : -99;
        track = gainC + TUNING.cardTrack + TUNING.bias[sp.key][3] > gainE ? 'cards' : 'energy';
    }
    const { dist } = topology(s.n);
    const threat = (L) => L.inv.reduce((a, p) => a + INVADER_DAMAGE[p.k], 0);
    const reached = new Set(landsInRange(s, seat, 1));
    let best = null;
    landsInRange(s, seat, range).forEach(id => {
        const L = s.lands[id];
        let score = 0;
        s.lands.forEach(M => {
            if (dist[id][M.id] <= 1) score += threat(M) * TUNING.placeThreat + M.dahan.length * 0.1;
        });
        if (L.presence[seat] === 1) score += sp.key === 'earth' ? 2.5 : 1.4;
        if (sp.key === 'river' && L.terrain === 'W' && L.presence[seat] === 0) score += 1.5;
        if (L.presence[seat] === 0) score += 0.8;
        if (L.presence[seat] >= 2) score -= 1.5;
        const danger = (matchesCard(s, L, s.invader.ravage) || matchesCard(s, L, s.invader.build)) && threat(L) >= 2;
        if (danger) score -= 2;
        score -= threat(L) * 0.35;
        if (L.blight) score -= 1;
        // 力の届く土地が、侵略者のいる所へどれだけ広がるか
        s.lands.forEach(M => { if (M.inv.length && dist[id][M.id] <= 1 && !reached.has(M.id)) score += TUNING.placeReach; });
        if (best === null || score > best.score + 1e-9) best = { score, land: id };
    });
    return { type: 'presence', track, land: best.land };
}

// カードの目安の値（得るカードを選ぶ・忘れるカードを選ぶ）
function cardValue(id) {
    const c = CARD[id];
    const words = c.text;
    let v = 1 + c.cost * 0.6;
    if (/ダメージ/.test(words)) v += TUNING.cardDamage;
    if (/破壊/.test(words)) v += TUNING.cardDestroy;
    if (/恐怖/.test(words)) v += TUNING.cardFear;
    if (/荒廃を/.test(words)) v += TUNING.cardBlight;
    if (c.speed === 'fast') v += TUNING.cardFast;
    if (c.major) v += 2;
    return v;
}

// このターンの侵略者フェイズ（恐怖カードと探検は先が分からないので除く）が済んだあとの盤面の写し
function afterInvaderPhase(s) {
    const t = cloneState(s);
    const ctx = silent(t);
    if (t.invader.ravage) ravage(ctx, t.invader.ravage);
    if (!t.result && t.invader.build) build(ctx, t.invader.build);
    t.invader.ravage = t.invader.build;
    t.invader.build = null;
    return t;
}

// powerMoves の手を、写しに起こす
const apply = (t, seat, m) => applyPower(silent(t), seat, m.command, powerInfo(t, seat, m.command.power), m.swift, m.extra);

// 写しの上で、その精霊の速さ speed の力を、良くなるものから順に使う（t を書き換える）
function playOut(t, seat, speed) {
    if (t.result) return;
    t.phase = speed;
    const sp = t.spirits[seat];
    sp.done = false;
    for (let i = 0; i < 8 && !t.result; i++) {
        const best = powerMoves(t, seat).reduce((a, m) => better(m, a), null);
        if (!best || best.gain <= 0) return;
        apply(t, seat, best);
    }
}

// このターンを最後まで写しの上で進めた盤面の良さ。seats の順に、各精霊の使ったカードと力を使う
function turnValue(s, seats) {
    let t = cloneState(s);
    seats.forEach(seat => playOut(t, seat, 'fast'));
    if (!t.result) t = afterInvaderPhase(t);
    seats.forEach(seat => playOut(t, seat, 'slow'));
    t.phase = 'slow';
    return judge(t);
}

// カードを使う段を済ませた仲間の席
const readyMates = (s, seat) => s.spirits.filter(x => x.seat !== seat && x.step === 'ready' && x.played.length).map(x => x.seat);

// カードを使う段：仲間が先に決めた力は済んだものとして盤面に起こし（担当を分ける）、手札の組み合わせを1枚ずつの良さで絞り、残った候補はターンの終わりまで試して選ぶ
function playMove(s, seat) {
    const sp = s.spirits[seat];
    const plays = cardPlays(s, seat);
    const hand = sp.hand;
    const mates = readyMates(s, seat);
    // 仲間が先に決めた分は、済んだものとして盤面に起こす（同じ土地を重ねて狙わない）
    const fastBoard = cloneState(s);
    mates.forEach(m => playOut(fastBoard, m, 'fast'));
    const slowBoard = fastBoard.result ? fastBoard : afterInvaderPhase(fastBoard);
    mates.forEach(m => playOut(slowBoard, m, 'slow'));
    const boardFor = (speed) => {
        const t = cloneState(speed === 'slow' ? slowBoard : fastBoard);
        t.phase = speed;
        return t;
    };
    const gainOf = {};
    hand.forEach(id => {
        const t = boardFor(CARD[id].speed);
        t.spirits[seat].played = [id];
        t.spirits[seat].used = [];
        t.spirits[seat].done = false;
        t.spirits.forEach(x => { x.repeat = null; });
        const moves = powerMoves(t, seat).filter(m => m.command.power === `c:${id}`);
        const best = moves.reduce((a, m) => better(m, a), null);
        gainOf[id] = best ? Math.max(0, best.gain) : 0;
        if (id === 'lboon') gainOf[id] = 0.8;
    });
    const innate = SPIRITS[sp.key].innate;
    const innateGain = {};
    const innateFor = (cards) => {
        const t = boardFor(innate.speed);
        t.spirits[seat].played = cards;
        const level = innateLevel(t, seat);
        if (!level) return 0;
        if (innateGain[level] !== undefined) return innateGain[level];
        t.spirits[seat].used = cards.map(c => `c:${c}`);
        t.spirits[seat].done = false;
        const best = powerMoves(t, seat).filter(m => m.command.power === `i:${innate.id}`).reduce((a, m) => better(m, a), null);
        innateGain[level] = best ? Math.max(0, best.gain) : 0;
        return innateGain[level];
    };
    const options = [{ gain: 0, cards: [] }];
    const n = hand.length;
    for (let mask = 1; mask < (1 << n); mask++) {
        const cards = hand.filter((_, i) => mask & (1 << i));
        if (cards.length > plays) continue;
        const cost = cards.reduce((a, c) => a + CARD[c].cost, 0);
        if (cost > sp.energy) continue;
        const gain = cards.reduce((a, c) => a + gainOf[c], 0) + innateFor(cards) - cost * TUNING.energyCost + cards.length * 0.05;
        options.push({ gain, cards });
    }
    options.sort((a, b) => b.gain - a.gain);
    // 1枚ずつの良さの合計は、重なる働きを二重に数える。上位の候補だけ、続けて使った盤面で比べ直す
    let best = null;
    options.slice(0, TUNING.plans).forEach(({ cards }) => {
        const t = cloneState(s);
        const me = t.spirits[seat];
        me.played = [...cards];
        me.used = [];
        const cost = cards.reduce((a, c) => a + CARD[c].cost, 0);
        me.energy -= cost;
        const gain = turnValue(t, [...mates, seat]) - cost * (TUNING.energyCost - TUNING.energy) + cards.length * 0.05;
        if (best === null || gain > best.gain + 1e-9) best = { gain, cards };
    });
    return { type: 'play', cards: best.cards };
}

// 力の段：すぐの良さが上位の手を、仲間の残りの力も含めてターンの終わりまで試して選ぶ
function powerMove(s, seat) {
    const moves = powerMoves(s, seat).sort((a, b) => b.gain - a.gain);
    const top = moves.slice(0, TUNING.look);
    if (!top.length) return moves[0] && moves[0].gain > -0.05 ? moves[0].command : { type: 'done' };
    const order = [seat, ...s.spirits.map(x => x.seat).filter(x => x !== seat)];
    const after = (command) => {
        const t = cloneState(s);
        if (command) usePower(silent(t), seat, command);
        if (t.result) return staticEval(t);
        if (s.phase === 'fast') return turnValue(t, order);
        order.forEach(x => playOut(t, x, 'slow'));
        return judge(t);
    };
    let best = { command: { type: 'done' }, gain: after(null) - 0.05 };
    top.forEach(({ command }) => {
        const gain = after(command);
        if (gain > best.gain + 1e-9) best = { command, gain };
    });
    return best.command;
}

// その席のおすすめの手（状態は変えない）。打てる手がなければ null
export function suggest(game, seat) {
    const s = game.s ?? game;
    if (s.result || !s.spirits[seat]) return null;
    if (game.actors && !game.actors().includes(seat)) return null;
    const sp = s.spirits[seat];
    if (s.phase === 'spirit') {
        if (sp.step === 'growth') {
            const options = SPIRITS[sp.key].growth;
            let best = 0;
            options.forEach((parts, i) => { const bias = TUNING.bias[sp.key];
                if (growthScore(s, seat, parts) + bias[i] > growthScore(s, seat, options[best]) + bias[best] + 1e-9) best = i; });
            return { type: 'growth', option: best };
        }
        if (sp.prompt?.kind === 'presence') return presenceMove(s, seat, sp.prompt.range);
        if (sp.prompt?.kind === 'deck') {
            const minorOk = s.minor.deck.length + s.minor.discard.length > 0;
            const majorOk = s.major.deck.length + s.major.discard.length > 0 && sp.hand.length + sp.discard.length > 0;
            const wantMajor = energyValue(s, seat) >= TUNING.majorEnergy && s.turn >= 3 && sp.hand.length + sp.discard.length >= 5;
            return { type: 'deck', deck: (wantMajor && majorOk) || !minorOk ? 'major' : 'minor' };
        }
        if (sp.prompt?.kind === 'pick') {
            const card = [...sp.prompt.cards].sort((a, b) => cardValue(b) - cardValue(a) || CARD[a].cost - CARD[b].cost || a.localeCompare(b))[0];
            return { type: 'pick', card };
        }
        if (sp.prompt?.kind === 'forget') {
            const pool = [...sp.hand, ...sp.discard].filter(c => c !== sp.prompt.gained);
            const card = pool.sort((a, b) => cardValue(a) - cardValue(b) || a.localeCompare(b))[0];
            return { type: 'forget', card };
        }
        if (sp.step === 'play') return playMove(s, seat);
        return null;
    }
    if (s.phase === 'fast' || s.phase === 'slow') {
        if (sp.done) return null;
        return powerMove(s, seat);
    }
    return null;
}

export const cpuSeatsToAct = (game) => game.actors().filter(seat => game.players[seat].isCPU);
export const isCpuTurn = (game) => cpuSeatsToAct(game).length > 0;

// CPU の席を1手進める（seat を省くと、待っている CPU の最初の席）。進めたら true
export function runCpuStep(game, seat = cpuSeatsToAct(game)[0]) {
    if (seat === undefined || game.isOver()) return false;
    const command = suggest(game, seat);
    if (command && game.applyCommand(seat, command)) return true;
    // 思わぬ形で通らなければ、いちばん単純な手で必ず進める
    for (const fallback of fallbackMoves(game, seat)) {
        if (game.applyCommand(seat, fallback)) return true;
    }
    return false;
}

function fallbackMoves(game, seat) {
    const s = game.s;
    const sp = s.spirits[seat];
    const list = [{ type: 'done' }, { type: 'play', cards: [] }, { type: 'growth', option: 0 }, { type: 'deck', deck: 'minor' }, { type: 'deck', deck: 'major' }];
    if (sp.prompt?.kind === 'pick') list.push({ type: 'pick', card: sp.prompt.cards[0] });
    if (sp.prompt?.kind === 'forget') list.push({ type: 'forget', card: [...sp.hand, ...sp.discard].find(c => c !== sp.prompt.gained) });
    if (sp.prompt?.kind === 'presence') {
        const land = landsInRange(s, seat, sp.prompt.range)[0];
        presenceSources(s, seat).forEach(track => list.push({ type: 'presence', track, land }));
    }
    return list;
}

export { ELEMENTS, elementsOf, meets };
