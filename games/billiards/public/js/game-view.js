/**
 * 見る人ごとの見え方
 * ビリヤードには隠れた情報がない。全員に、ボールの位置・手番・落とした数・直近の1打の軌道を見せる
 * 直近の1打の軌道（lastShot）は、サーバーが計算した結果。画面はそれを再生する（シードや操作の記録は入れない）
 * seat が null なら観戦者
 */

import { lowestBall, groupOf } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const over = game.isOver();
    const eight = game.variant === 'eight';
    const snooker = game.variant === 'snooker';
    return {
        seat,
        variant: game.variant,
        eightLoss: s.eightLoss === true,
        targets: over ? [] : game.targets(),
        current: game.current,
        first: game.first,
        phase: over ? 'end' : (s.breakShot ? 'break' : 'play'),
        balls: s.balls.map(b => ({ id: b.id, x: b.x, y: b.y, out: b.out })),
        lowest: eight || snooker ? null : lowestBall(s.balls),
        ...(snooker ? { onColour: s.onColour } : {}),
        placement: game.placement,          // null・'kitchen'・'free'（手球を置ける条件）
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU,
            shots: s.shots[p.id], fouls: s.fouls[p.id], potted: s.potted[p.id].slice(),
            ...(snooker ? { score: s.scores[p.id] } : {}),
            ...(eight ? { group: s.groups[p.id], left: s.groups[p.id] ? s.balls.filter(b => !b.out && groupOf(b.id) === s.groups[p.id]).map(b => b.id) : [] } : {})
        })),
        over,
        winner: game.winner,
        shotSeq: game.commands.length,
        lastShot: game.lastShot ? structuredClone(game.lastShot) : null,
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}
