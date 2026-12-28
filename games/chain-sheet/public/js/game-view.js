/**
 * 画面に渡す情報。用紙とダイスは全員が見てよい。seed（これから振る目）は入れない
 */

import { areaScores, starPoints, copySheet } from './sheet.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const actor = game.actor();
    const mine = seat !== null && seat !== undefined && seat === actor;
    return {
        phase: game.phase,
        round: game.round,
        rounds: game.rounds,
        active: game.active,
        actor,
        viewer: seat ?? null,
        dice: { ...game.dice },
        rolled: [...game.rolled],
        picked: [...game.picked],
        tray: [...game.tray],
        choices: [...game.choices()],
        pending: game.pending.length ? { ...game.pending[0] } : null,
        moves: mine ? game.moves() : [],
        players: game.players.map((p) => ({
            seat: p.seat, name: p.name, isCPU: p.isCPU, sheet: copySheet(p.sheet),
            areas: areaScores(p.sheet), stars: starPoints(p.sheet), score: game.score(p.seat)
        })),
        events: game.events.filter((e) => e.id > since).map((e) => ({ ...e, got: e.got && [...e.got] })),
        commandCount: game.commands.length,
        result: game.isOver() ? { winners: game.winners() } : null
    };
}

// 決着の音。席のない観戦の人には、勝ち負けの音ではなく知らせを鳴らす
export function resultSound(view) {
    if (view.viewer === null) return 'notify';
    return view.players.length === 1 || view.result.winners.includes(view.viewer) ? 'win' : 'lose';
}
