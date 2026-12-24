/**
 * CPU とおすすめ
 * CPU が使うのは、出ている字・場の札・読み終えた歌だけ。強さは「何字で気づくか」と「気づいてから取るまでの時間」
 * 乱数は、ゲームのシード・首の番号・席から作る（ルールの乱数とは別）
 */

import { createRandom } from './random.js';
import { upperChars } from './game.js';
import { decidedLength } from './kimariji.js';
import { poemOf } from './poems.js';

export const CPU_STYLES = {
    easy: { extra: [3, 7], delay: [1800, 3400], fault: 0.1 },
    normal: { extra: [1, 3], delay: [1200, 2300], fault: 0.04 },
    strong: { extra: [0, 1], delay: [700, 1300], fault: 0.01 }
};

const between = (random, [low, high]) => low + Math.floor(random() * (high - low + 1));

// この首で、席の CPU がいつ何をするか
export function planOf(game, seat, level = game.level) {
    const style = CPU_STYLES[level];
    const random = createRandom((game.seed ^ Math.imul(game.reading.id, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);
    const { no } = game.reading;
    const length = upperChars(no).length;
    const known = decidedLength(no, game.unread());
    const at = Math.min(length, known + between(random, style.extra));
    const delay = between(random, style.delay);
    const slip = random() < style.fault;
    const cards = game.field.filter((card) => card.owner === null);
    const right = cards.find((card) => card.no === no);
    // 勇み足：決まる前に、出だしの合う別の札に手を出す
    if (slip) {
        const head = upperChars(no).slice(0, 1);
        const wrong = cards.filter((card) => card.no !== no && poemOf(card.no).upper.startsWith(head));
        const pool = wrong.length ? wrong : cards.filter((card) => card.no !== no);
        if (pool.length) return { at: Math.max(1, Math.min(at, known - 1)), delay: Math.floor(delay / 2), card: pool[Math.floor(random() * pool.length)].no };
    }
    return { at, delay, card: right?.no ?? null };
}

const commandOf = (game, plan) => (plan.card === null
    ? { type: 'pass', reading: game.reading.id }
    : { type: 'take', card: plan.card, reading: game.reading.id });

// 次に起きること（時間で起きること・CPU の手）。同じ時刻なら、字が出るのが先
// levels：席ごとに強さを変える（CPU 同士の対戦を測るとき）
export function nextEvent(game, levels = []) {
    let next = game.timeEvent();
    if (!next) return null;
    const cpus = game.players.filter((p) => p.isCPU && !p.out)
        .map((p) => ({ seat: p.seat, plan: planOf(game, p.seat, levels[p.seat] ?? game.level) }))
        .filter(({ plan }) => plan.card === null || game.cardOf(plan.card));
    const speedOf = ({ plan }) => plan.at * game.charMs + plan.delay;
    // 人がみな手を出せなくなったら、待たずに CPU の速い順に決着させる
    if (game.players.some((p) => !p.isCPU) && game.players.every((p) => p.isCPU || p.out)) {
        const first = cpus.sort((a, b) => speedOf(a) - speedOf(b))[0];
        // 1字も出ていなければ、CPU も見送る
        if (first && game.reading.shown < 1) first.plan.card = null;
        return first ? { due: game.lastT, seat: first.seat, command: commandOf(game, first.plan) } : next;
    }
    if (game.reading.shown < 1) return next;
    for (const { seat, plan } of cpus) {
        const due = Math.max(game.lastT, game.charAt(plan.at) + plan.delay);
        if (due < next.due) next = { due, seat, command: commandOf(game, plan) };
    }
    return next;
}

// 時刻 until までに起きることを、順に打つ。戻り値は打った数
export function runUntil(game, until, levels = []) {
    let count = 0;
    while (!game.isOver && count < 400) {
        const next = nextEvent(game, levels);
        if (!next || next.due > until) break;
        if (!game.applyCommand(next.seat, { ...next.command, t: next.due })) break;
        count += 1;
    }
    return count;
}

// おすすめ：1首に決まっていれば、その札を取る（場になければ見送る）。決まる前は、見送るだけ
export function suggest(game, seat) {
    if (game.isOver || !game.players[seat] || game.players[seat].out) return null;
    const reading = game.reading.id;
    if (game.reading.shown >= 1 && game.decided()) {
        const card = game.cardOf(game.reading.no);
        return card ? { type: 'take', card: card.no, reading } : { type: 'pass', reading };
    }
    return { type: 'pass', reading };
}
