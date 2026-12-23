/**
 * プレイヤーから見てよい情報を集めたビュー（JSON にできる形）
 * このゲームに伏せた情報はない（氷・ペンギン・取った氷は全員に見えている）ので、全員に同じ中身を送る
 * シードと CPU の迷いに使う値（cpuSalt）は入れない（CPU の手が読めてしまうため）
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const turnSeat = game.isOver() ? null : game.current;
    return {
        you: seat,
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            catch: [...p.catch],
            ...game.score(p.id),
            out: p.out
        })),
        fish: [...game.fish],
        penguins: game.penguins.map(p => ({ owner: p.owner, cell: p.cell })),
        perPlayer: game.perPlayer,
        current: game.current,
        turnNumber: game.turnNumber,
        phase: game.phase,
        answering: game.actors(),
        // 今の番の人ができること
        placeable: game.phase === 'place' ? game.placeable() : [],
        moves: game.phase === 'move' && turnSeat !== null
            ? Object.fromEntries(game.movablePenguins(turnSeat).map(i => [i, game.movesOf(i)]))
            : {},
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}

// 画面で「待った」を押せるか。終局のあとは押せない（結果を記録したあとに打ち直すと、記録と画面が食い違う）
export const canUndoNow = (view) => Boolean(view.canUndo) && view.phase !== 'end';

// 盤に残して見せる直前の手：you の最後の手より後の、ほかの人の手（多くても人数-1手）。自分が最後に動いたなら空
export function recentMoves(events, you, count) {
    const moves = events.filter(e => e.type === 'move');
    const out = [];
    for (let i = moves.length - 1; i >= 0 && out.length < count - 1; i--) {
        if (moves[i].seat === you) break;
        out.unshift(moves[i]);
    }
    return out;
}

// 同じ更新で抜けた人の知らせ。1つの文にまとめる
export function retireMessage(events, players, you) {
    const retired = events.filter(e => e.type === 'retire');
    if (retired.length === 0) return '';
    const names = retired.map(e => (e.seat === you ? 'あなた' : players[e.seat].name)).join('と');
    const tiles = retired.reduce((sum, e) => sum + e.cells.length, 0);
    return `${names}のペンギンは、もう動けません（足もとの氷${tiles}枚を取りました）`;
}

// 盤を押したのに何もできない理由（できる・何も言わないときは null）。selected は選んでいる自分のペンギン
export function tapReason(view, cell, selected) {
    if (cell === null || view.phase === 'end') return null;
    if (!view.answering.includes(view.you)) return '相手の番です';
    const at = view.penguins.findIndex(p => p.cell === cell);
    if (view.phase === 'place') {
        if (view.placeable.includes(cell)) return null;
        if (at >= 0) return 'もうペンギンがいます';
        return view.fish[cell] > 0 ? '置けるのは魚1匹の氷だけです' : '穴には置けません';
    }
    if (at >= 0) {
        if (view.penguins[at].owner !== view.you) return 'それは相手のペンギンです';
        return view.moves[at] ? null : 'そのペンギンは動けません';
    }
    if (selected === null) return '先に、動かすペンギンを押してください';
    return view.moves[selected]?.includes(cell) ? null : 'まっすぐ進める氷にだけ動けます';
}

// 魚の数が同じで並んだときの決め手。並んでいなければ空
export function tieNote(players, winners) {
    const best = Math.max(...players.map(p => p.fish));
    const top = players.filter(p => p.fish === best);
    if (top.length < 2) return '';
    if (winners.length === 1) return `魚は同じ${best}匹。氷の枚数が多い${players[winners[0]].name}の勝ちです`;
    return `魚${best}匹・氷${players[winners[0]].tiles}枚で並んだので、勝ちを分け合います`;
}
