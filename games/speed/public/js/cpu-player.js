/**
 * CPU と、時刻で起きること（CPU がカードを出す・「スピード！」のめくり直し）
 *
 * CPU の強さは、考える間（出すまでの時間）と見落としで分ける。手の良し悪しでは分けない（出せるカードを早く出すだけのゲーム）
 * - 出せる手（場札と台札の組）ごとに、出す時刻を決める：
 *   「自分が最後に出してから、考える間のあと」と「その手が出せるようになってから、気づく間のあと」の遅いほう
 * - ときどき見落とす（気づくのがさらに遅れる）。見落としても、いつかは必ず出す（出せるのに止まったままにならない）
 * - 一番早い手を出す
 * 乱数はゲームの乱数を使わず、「シード・席・出した枚数・カード・台札」から作った別の乱数で決める
 * （場が同じなら同じ時刻になり、局面だけから決まるので、記録の再現も、サーバーでの作り直しもずれない）
 * どの操作も人と同じ applyCommand を通るので、そのまま記録・再現できる
 *
 * 4人（2組）では、CPU は自分の場札だけを出す（組の相手の札は取らない）。3人の CPU が同時に動くので、考える間を TEAM_PACE 倍にする
 * （相手の組の2人を合わせた速さが、2人で遊ぶときの CPU 1人分になる）
 */

import { normalizeLevel } from './game.js';
import { createRandom } from './random.js';

// 強さごとの、考える間（ミリ秒。mean を中心に ±spread でばらつく。min より短くはならない）、
// 気づく間（考える間に対する割合）、見落とす割合、見落としたときの遅れ（ミリ秒）
export const CPU_LEVELS = {
    easy: { mean: 3000, spread: 1100, min: 1500, react: 0.7, miss: 0.4, extra: 2600 },
    normal: { mean: 1500, spread: 500, min: 750, react: 0.65, miss: 0.14, extra: 1500 },
    strong: { mean: 950, spread: 300, min: 520, react: 0.6, miss: 0.04, extra: 900 }
};

export const TEAM_PACE = 2;

// 2つの数を混ぜて 32 ビットにする
function mix(a, b) {
    let h = Math.imul((a ^ 0x9E3779B9) >>> 0, 0x85EBCA6B) ^ b;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
    return (h ^ (h >>> 16)) >>> 0;
}

// 手ごとの乱数（ゲームの乱数とは別）
function playRandom(game, seat, play) {
    const player = game.players[seat];
    let h = mix(game.seed, seat + 1);
    h = mix(h, player.plays * 31 + game.flips * 7 + 1);
    h = mix(h, player.tableau[play.slot] * 64 + play.slot * 2 + play.pile);
    h = mix(h, game.piles[play.pile].length + 7919);
    return createRandom(h);
}

// 3つの乱数の平均で、真ん中に寄ったばらつき（-1〜1）
const bell = random => ((random() + random() + random()) / 3 - 0.5) * 2;

// CPU の席が次に出す手と、その時刻（{ slot, pile, due }。出せなければ null）。level を省くとゲームの強さ
export function cpuPlay(game, seat, level = game.level) {
    const player = game.players[seat];
    if (!player || game.isOver) return null;
    const speed = CPU_LEVELS[normalizeLevel(level)];
    const pace = game.teams ? TEAM_PACE : 1;
    let best = null;
    for (const play of game.legalPlays(seat)) {
        const random = playRandom(game, seat, play);
        const think = Math.max(speed.min, speed.mean + bell(random) * speed.spread) * pace;
        const possibleAt = Math.max(player.slotSince[play.slot], game.pileSince[play.pile]);
        let due = Math.max(player.actedAt + think, possibleAt + think * speed.react);
        if (random() < speed.miss) due += speed.extra * pace * (0.6 + 0.8 * random());
        due = Math.max(Math.round(due), game.lastT);
        if (!best || due < best.due) best = { ...play, due };
    }
    return best;
}

// 次に起きること（一番早いもの。同じ時刻なら、カードを出す（席の若い順）→ めくり直す）。なければ null
// levels：席ごとの強さ（CPU どうしの対戦で比べるとき）
export function nextEvent(game, levels = null) {
    if (game.isOver) return null;
    let best = null;
    const consider = (event) => {
        if (!best || event.due < best.due || (event.due === best.due && event.order < best.order)) best = event;
    };
    game.players.forEach((player, seat) => {
        if (!player.isCPU) return;
        const play = cpuPlay(game, seat, levels?.[seat] ?? game.level);
        if (play) consider({ seat, due: play.due, order: seat, command: { type: 'play', slot: play.slot, pile: play.pile } });
    });
    consider({ seat: 0, due: game.flipDue(), order: 100, command: { type: 'flip' } });
    return best;
}

// t の時刻までに来たことをすべて起こす。起こした数を返す
export function runUntil(game, t, limit = 100, levels = null) {
    let moved = 0;
    while (moved < limit && !game.isOver) {
        const next = nextEvent(game, levels);
        if (!next || next.due > t) break;
        if (!game.applyCommand(next.seat, { ...next.command, t: next.due })) break;
        moved += 1;
    }
    return moved;
}

// その席が今打てる操作（オンラインの試験で使う）：出せるカードがあれば出す、どちらも出せなければめくり直す。どちらでもなければ null
// 画面にヒントは出さない（出せるカードを早く見つけることを競うゲームなので）
export function suggest(game, seat) {
    if (game.isOver || !game.players[seat]) return null;
    const [play] = game.legalPlays(seat);
    if (play) return { type: 'play', slot: play.slot, pile: play.pile };
    const partner = game.partnerOf(seat);
    const [help] = partner === null ? [] : game.legalPlays(partner);
    if (help) return { type: 'play', slot: help.slot, pile: help.pile, owner: partner };
    if (game.stuck()) return { type: 'flip' };
    return null;
}
