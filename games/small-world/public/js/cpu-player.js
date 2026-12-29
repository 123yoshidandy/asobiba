/**
 * CPU。見える情報（盤面・種族・コイン・並び）だけで決める。山の並びとサイコロの先は見ない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。揺れには、状態から作った別の乱数を使う
 *
 * - 組を選ぶ：部隊の数＋種族と特殊能力の強さの目安＋上に乗ったコイン−払うコイン が一番大きい組
 * - 征服：領域の値打ち（毎番のコイン・種族や特殊能力のボーナス・相手を削る分・守りやすさ）から、要る部隊の数を引いた点が一番高い領域
 *         部隊が足りなくなったら、届く見込みが一番高い領域にサイコロで賭ける（外れても失うものはない）
 * - 衰退：この番に取れそうな領域が少なく、持っている領域が多いとき。最後のラウンドでは衰退しない
 * 強さ：やさしい（通る手からほぼ無作為に。1手ごとに15%だけ、ふつうの手）・ふつう・つよい（ふつうの重みを測って変えたもの）
 * つよいは、3〜5人では人数ごとの重み（STRONG_BY_PLAYERS）を重ねる
 */

import { createRandom } from './random.js';
import { RACES, POWERS, isWater } from './data.js';
import {
    mapOf, regionsOf, powerOf, readyHand, conquestTargets, dragonTargets, sorceryTargets, canDecline, canRoll,
    canFinishRedeploy, peaceOptions, canStoutDecline, threatOf, seatOf, canAttack, conquestCost
} from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };

// 旧い強さの id（保存・部屋の設定に残っているもの）を今の3段階に直す
export const normalizeLevel = createNormalizeLevel();

const EASY_SENSIBLE = 0.15; // やさしい：この確率でだけ、ふつうの手を選ぶ

// costWeight：征服に要る部隊の重み／bonus：種族・特殊能力の強さの目安の重み／tokenWeight：組の部隊の数の重み（既定1）／declineMine：衰退を考え始める領域の数
// declineEst：衰退する目安（この番に取れそうな領域の数がこれ以下。既定1）／enemy：2人戦で、相手の領域を取る値打ちの倍率（既定1。3人以上は enemyMany）
// coinWeight：組に乗ったコイン−払うコインの重み（既定1）／raceAdjust・powerAdjust：種族・特殊能力の強さの目安への足し引き
// region：領域の値打ちの重み（REGION_WEIGHTS を上書き。exposed は、隣にいる衰退していない相手の領域1つごとに引く値）。つよいの値は、ふつうとの2人戦を繰り返して決めた
export const PROFILES = {
    easy: { level: 'easy', jitter: 1.2, stopEarly: 0.12, costWeight: 0.35, bonus: 1, declineMine: 3 },
    normal: { level: 'normal', jitter: 0.05, stopEarly: 0, costWeight: 0.45, bonus: 1, declineMine: 3 },
    strong: {
        level: 'strong', jitter: 0.05, stopEarly: 0, costWeight: 0.6, bonus: 3, tokenWeight: 2, coinWeight: 1.3, declineMine: 1, declineEst: 1.5, enemy: 1.5,
        raceAdjust: { amazons: 0.9, elves: 0.9, ratmen: 1.5, tritons: 0.9 },
        powerAdjust: { berserk: 0.9, bivouacking: -0.9, commando: 1.5, dragon: 0.9, flying: -1.5, mounted: 0.9, wealthy: -1.5 },
        region: { enemy: 0.6, leader: 0.7, adjacent: -0.05 }
    }
};

// 3人以上のつよいの重み（PROFILES.strong に重ねる）。「つよい1人・ほかはふつう」の対戦で、人数ごとに合わせた
const STRONG_BY_PLAYERS = {
    3: { costWeight: 0.81, bonus: 2.222, declineEst: 1, region: { enemy: 0.375 } },
    4: { enemyMany: 0.391, tokenWeight: 2.4, declineEst: 1, region: { exposed: 0.125 } },
    5: { enemyMany: 0.391, declineEst: 1, region: { exposed: 0.25 } }
};

function byPlayers(profile, players) {
    const extra = profile === PROFILES.strong ? STRONG_BY_PLAYERS[players] : null;
    return extra ? { ...profile, ...extra, region: { ...profile.region, ...extra.region } } : profile;
}

const RACE_BONUS = {
    amazons: 3, dwarves: 0.5, elves: 1, ghouls: 1, giants: 1, halflings: 1.5, humans: 1, orcs: 1,
    ratmen: 0, skeletons: 1.5, sorcerers: 2, tritons: 1, trolls: 1.5, wizards: 1
};
const POWER_BONUS = {
    alchemist: 0, berserk: 1.5, bivouacking: 1.5, commando: 2, diplomat: 0.5, dragon: 2, flying: 2, forest: 1,
    fortified: 1, heroic: 1.5, hill: 1, merchant: 1.5, mounted: 1.5, pillaging: 1.5, seafaring: 1, spirit: 1.5,
    stout: 1.5, swamp: 1, underworld: 1, wealthy: 4.5
};

const profileOf = (game, seat) => PROFILES[normalizeLevel(game.players[seat]?.cpuLevel)];

export const isCpuTurn = (game) => game.phase === 'play' && game.players[game.current].isCPU;
export const cpuActors = (game) => (isCpuTurn(game) ? [game.current] : []);

// 状態から作る乱数（同じ状態なら同じ判断になる）
const rngFor = (game, seat) => createRandom((Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 7, 40503) ^ (game.eventSeq ?? 0)) >>> 0);

// 一番コインの多いほかの人
function leaderOf(game, seat) {
    const others = game.players.filter(p => p.id !== seat);
    return others.reduce((a, b) => (b.coins > a.coins ? b : a), others[0]).id;
}

// 相手の領域を取る値打ちの倍率。2人戦は相手を削った分が、そのまま相対の差になる
const enemyScale = (game, profile) => (game.players.length === 2 ? profile.enemy : profile.enemyMany) ?? 1;

// 領域の値打ちの重み。enemy：相手の衰退していない種族を削る分／leader：一番コインの多い人を削る上乗せ／adjacent：自分の領域の隣
const REGION_WEIGHTS = { enemy: 0.4, leader: 0.3, adjacent: 0.15 };

// 領域の値打ち（この種族で持ったとき）
function regionValue(game, race, id, profile, enemy = 1) {
    const weights = { ...REGION_WEIGHTS, ...profile.region };
    const map = mapOf(game);
    const info = map.regions[id];
    const r = game.regions[id];
    const band = game.bands[race];
    const seat = band.seat;
    const power = powerOf(game, race);
    let v = 1;
    if (!band.declined) {
        if (race === 'humans' && info.terrain === 'farm') v += 1;
        if (race === 'wizards' && info.special === 'magic') v += 1;
        if (race === 'dwarves' && info.special === 'mine') v += 1;
        if ((power === 'forest' && info.terrain === 'forest') || (power === 'hill' && info.terrain === 'hill') || (power === 'swamp' && info.terrain === 'swamp')) v += 1;
        if (power === 'merchant') v += 0.8;
        if (r.count > 0 && (race === 'orcs' || power === 'pillaging')) v += 1;
        if (r.count > 0 && race === 'skeletons') v += 0.5;
    }
    const owner = seatOf(game, id);
    if (owner >= 0 && owner !== seat) {
        const other = game.bands[r.race];
        v += (other.declined ? 0.3 : weights.enemy + 0.15 * r.count) * enemy;
        if (owner === leaderOf(game, seat)) v += weights.leader * enemy;
    } else if (owner === seat) {
        v -= 1.3;      // 自分の衰退した種族の領域を取ると、1金を失う
    }
    if (info.terrain === 'mountain') v += 0.3;
    if (isWater(info.terrain)) v += 0.2;
    v += weights.adjacent * info.adj.filter(a => game.regions[a].race === race).length;
    // 取ったあとに狙われやすい領域は、低く見る
    if (weights.exposed) {
        v -= weights.exposed * info.adj.filter(a => {
            const near = seatOf(game, a);
            return near >= 0 && near !== seat && !game.bands[game.regions[a].race].declined;
        }).length;
    }
    return v;
}

function bestOf(list, score) {
    let best = null;
    let bestScore = -Infinity;
    for (const item of list) {
        const s = score(item);
        if (s > bestScore) {
            best = item;
            bestScore = s;
        }
    }
    return best;
}

// この番に取れそうな領域の数（隣り合いの変化は見ない、ざっくりの見積もり）
function estimateConquests(game, race, hand) {
    const costs = game.regions.map((_, id) => id)
        .filter(id => game.regions[id].race !== race)
        .filter(id => canAttack(game, race, id))
        .map(id => conquestCost(game, race, id))
        .sort((a, b) => a - b);
    let left = hand;
    let count = 0;
    for (const cost of costs) {
        if (cost > left) {
            if (cost - left <= 1) count += 0.5;
            break;
        }
        left -= cost;
        count++;
    }
    return count;
}

function shouldDecline(game, seat, profile, random) {
    const race = game.players[seat].active;
    if (!race || game.round >= game.rounds) return false;
    const hand = readyHand(game, race);
    const mine = regionsOf(game, race).length;
    const est = estimateConquests(game, race, hand);
    if (mine === 0) return hand < 3;
    const estMax = profile.declineEst ?? 1;
    return (est <= estMax && mine >= profile.declineMine) || (est <= estMax + 1 && hand <= (profile.declineHand ?? 3) && mine >= profile.declineMine + 2);
}

function pickCombo(game, seat, profile, random) {
    const player = game.players[seat];
    const roundsLeft = game.rounds - game.round + 1;
    const options = game.row.map((c, i) => ({ ...c, i })).filter(c => c.i <= player.coins);
    const value = (c) => {
        let v = (RACES[c.race].tokens + POWERS[c.power].tokens) * (profile.tokenWeight ?? 1) + (RACE_BONUS[c.race] + POWER_BONUS[c.power]
            + (profile.raceAdjust?.[c.race] ?? 0) + (profile.powerAdjust?.[c.power] ?? 0)) * profile.bonus + (c.coins - c.i) * (profile.coinWeight ?? 1);
        if (c.power === 'alchemist') v += Math.min(roundsLeft, 4) * 0.8;
        if (roundsLeft <= 2 && c.power === 'spirit') v -= 1;
        return v + (random() - 0.5) * profile.jitter * 4;
    };
    return { type: 'pick', index: bestOf(options, value).i };
}

function conquerStep(game, seat, profile, random) {
    if (canDecline(game) && shouldDecline(game, seat, profile, random)) return { type: 'decline' };
    const race = game.acting;
    const sorcery = sorceryTargets(game);
    if (sorcery.length) return { type: 'sorcery', region: bestOf(sorcery, id => regionValue(game, race, id, profile)) };
    if (canRoll(game)) return { type: 'roll' };
    const hand = readyHand(game, race);
    const targets = conquestTargets(game);
    const normal = targets.filter(t => !t.final);
    const dragon = dragonTargets(game);
    // 竜は、守りの固い領域に使う
    if (dragon.length) {
        const best = bestOf(dragon, id => regionValue(game, race, id, profile) + conquestCost(game, race, id) * 0.6);
        if (conquestCost(game, race, best) >= 3 || normal.length === 0) return { type: 'dragon', region: best };
    }
    if (game.step.conquered.length > 0 && random() < profile.stopEarly) return { type: 'redeploy' };
    if (normal.length) {
        const best = bestOf(normal, t => regionValue(game, race, t.id, profile, enemyScale(game, profile)) - profile.costWeight * t.need + (random() - 0.5) * profile.jitter);
        return { type: 'conquer', region: best.id };
    }
    const finals = targets.filter(t => t.final);
    if (finals.length && hand >= 1) {
        const best = bestOf(finals, t => regionValue(game, race, t.id, profile) * 0.3 - (t.cost - hand));
        return { type: 'conquer', region: best.id };
    }
    return { type: 'redeploy' };
}

function redeployStep(game, seat, profile) {
    if (!canFinishRedeploy(game)) {
        // 自動の配置のあとで手に残ることはないが、念のため一番脅かされている領域に置く
        const race = game.acting;
        const mine = regionsOf(game, race);
        return { type: 'place', region: bestOf(mine, id => threatOf(game, race, id)) };
    }
    if (game.step.ghoul) return { type: 'done' };
    const command = { type: 'done' };
    const peace = peaceOptions(game);
    if (peace.length) {
        // 自分の領域の隣に、一番多くの部隊を置いている人と和平を結ぶ
        const map = mapOf(game);
        const mine = regionsOf(game, game.acting);
        const pressure = (s) => mine.reduce((sum, id) => sum + map.regions[id].adj
            .filter(a => seatOf(game, a) === s && !game.bands[game.regions[a].race].declined)
            .reduce((t, a) => t + game.regions[a].count, 0), 0);
        command.peace = bestOf(peace, pressure);
    }
    if (canStoutDecline(game) && game.round < game.rounds) {
        const race = game.acting;
        const mine = regionsOf(game, race);
        const spare = mine.reduce((s, id) => s + game.regions[id].count - 1, 0);
        if (mine.length >= 3 && spare <= 2) command.decline = true;
    }
    return command;
}

// やさしい：通る手から無作為に選ぶ
function randomCommand(game, seat, random) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    switch (game.stage) {
        case 'pick': {
            const options = game.row.map((c, i) => i).filter(i => i <= game.players[seat].coins);
            return { type: 'pick', index: pick(options) };
        }
        case 'conquer': {
            if (canDecline(game) && random() < 0.15) return { type: 'decline' };
            const sorcery = sorceryTargets(game);
            if (sorcery.length) return { type: 'sorcery', region: pick(sorcery) };
            if (canRoll(game)) return { type: 'roll' };
            const targets = conquestTargets(game);
            const dragon = dragonTargets(game);
            const hand = readyHand(game, game.acting);
            const options = [...targets.filter(t => !t.final || hand >= 1).map(t => ({ type: 'conquer', region: t.id })), ...dragon.map(id => ({ type: 'dragon', region: id }))];
            if (!options.length || (game.step.conquered.length > 0 && random() < 0.3)) return { type: 'redeploy' };
            return pick(options);
        }
        default: return redeployStep(game, seat, PROFILES.normal);
    }
}

// CPU の次の操作
export function chooseCommand(game, seat = game.current, profile = profileOf(game, seat)) {
    const random = rngFor(game, seat);
    // やさしい：1手ごとに15%だけふつうの手、それ以外は通る手から無作為に
    if (profile.level === 'easy') {
        if (random() >= EASY_SENSIBLE) return randomCommand(game, seat, random);
        profile = PROFILES.normal;
    }
    profile = byPlayers(profile, game.players.length);
    switch (game.stage) {
        case 'pick': return pickCombo(game, seat, profile, random);
        case 'conquer': return conquerStep(game, seat, profile, random);
        case 'redeploy': return redeployStep(game, seat, profile);
        default: return null;
    }
}

// CPU に1手打たせる。思わぬ理由で断られたら、いちばん単純な手で進める
// 人の席のおすすめの手（ヒント）。CPU（ふつう）と同じ判断（見える情報だけ）。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.phase !== 'play' || game.current !== seat) return null;
    return chooseCommand(game, seat, PROFILES.normal);
}

export function runCpuStep(game, seat = game.current, profile = profileOf(game, seat)) {
    if (game.phase !== 'play' || game.current !== seat) return false;
    const command = chooseCommand(game, seat, profile);
    if (command && game.applyCommand(seat, command)) return true;
    const fallbacks = [{ type: 'redeploy' }, { type: 'done' }, { type: 'pick', index: 0 }, { type: 'decline' }];
    if (game.stage === 'redeploy' && game.bands[game.acting]?.hand > 0) {
        const mine = regionsOf(game, game.acting);
        if (mine.length) fallbacks.unshift({ type: 'place', region: mine[0] });
    }
    return fallbacks.some(c => game.applyCommand(seat, c));
}
