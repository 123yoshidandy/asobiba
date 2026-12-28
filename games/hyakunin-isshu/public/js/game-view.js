/**
 * その席（観戦は null）から見てよい情報
 * 読んでいる歌の番号・まだ出ていない字・これから読む順番・シードは入れない
 */

import { shownText, upperChars } from './game.js';

export function createGameView(game, seat) {
    const reading = game.isOver ? null : game.reading;
    const next = game.timeEvent();
    return {
        phase: game.phase,
        mode: game.mode,
        level: game.level,
        size: game.size,
        speed: game.speed,
        viewer: seat ?? null,
        commandCount: game.commands.length,
        reading: reading && {
            id: reading.id,
            start: reading.start,
            text: shownText(reading.no, reading.shown),
            shown: reading.shown,
            complete: reading.shown >= upperChars(reading.no).length
        },
        nextAt: next?.due ?? null,
        field: game.field.map(({ no, owner }) => ({ no, owner })),
        players: game.players.map((p) => ({ seat: p.seat, name: p.name, isCPU: p.isCPU, cards: p.cards, faults: p.faults, out: p.out, score: game.score(p.seat) })),
        events: game.events.map((event) => ({ ...event })),
        result: game.isOver ? { winners: game.winners() } : null,
        startedAt: game.startedAt ?? null
    };
}

// 決着の音。席のない観戦の人には、勝ち負けの音ではなく知らせを鳴らす
export function resultSound(view) {
    if (view.viewer === null) return 'notify';
    return view.players.length === 1 || view.result.winners.includes(view.viewer) ? 'win' : 'lose';
}
