/**
 * プレイヤーから見たビュー（JSON にできる形）
 * 囲碁に隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 * ビューの席の番号（you・players・current・winner・clock など）は色の順（0：黒、1：白）。画面は色だけを考えればよい
 */

export function clockView(game) {
    if (!game.clock) return null;
    return {
        config: { ...game.clockConfig },
        sides: game.clock.map(side => ({ ...side })),
        running: game.clockSeat(),
        startedAt: game.turnStartedAt ?? null
    };
}

// 黒が席1の対局は、席の順で作ったビューを色の順に直す（0と1を入れ替える）
function inColorOrder(view) {
    const other = (seat) => (seat === 0 || seat === 1 ? 1 - seat : seat);
    const reverse = (list) => [list[1], list[0]];
    return {
        ...view,
        you: other(view.you),
        players: reverse(view.players).map((p, id) => ({ ...p, id })),
        current: other(view.current),
        agreed: reverse(view.agreed),
        winner: other(view.winner),
        result: view.result && { ...view.result, winner: other(view.result.winner) },
        lastMove: view.lastMove && { ...view.lastMove, seat: other(view.lastMove.seat) },
        clock: view.clock && { ...view.clock, sides: reverse(view.clock.sides), running: other(view.clock.running) },
        events: view.events.map(e => ({
            ...e,
            ...('seat' in e ? { seat: other(e.seat) } : {}),
            ...('winner' in e ? { winner: other(e.winner) } : {})
        }))
    };
}

// 死に石を決める段階で、盤の下に出す言葉。自分が確定して相手がまだなら、待っていることを出す
export function scoringGuide(view) {
    const mine = view.you === 0 || view.you === 1;
    if (!mine) return '死に石の確認';      // 観戦している人は直せない
    return view.agreed[view.you] && !view.agreed.every(Boolean) ? '相手の確定を待っています' : '違う石は押して直す';
}

// 死に石が直されて、自分の確定が外れたか（画面で知らせる）
export function confirmCancelled(prev, view) {
    return prev?.phase === 'scoring' && view.phase === 'scoring' && Boolean(prev.agreed[view.you]) && !view.agreed[view.you];
}

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const scoring = game.phase === 'scoring';
    const hasSeat = seat !== null && seat !== undefined;
    const score = scoring || (over && game.result?.reason === 'score') ? game.score() : null;
    const view = {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        size: game.size,
        options: { ...game.options },
        board: [...game.board],
        current: game.current,
        toPlay: game.stoneOf(game.current),
        phase: game.phase,
        moveNumber: game.moveNumber,
        passes: game.passes,
        ko: game.ko,
        placed: [...game.placed],
        prisoners: { ...game.prisoners },
        myTurn: !over && hasSeat && game.actors().includes(seat),
        lastMove: game.lastMove ? { ...game.lastMove, captured: [...game.lastMove.captured] } : null,
        // 2手ずつのときだけ：この手番の打った数と残り、最後に打った手番の石
        ...(game.options.double ? { turn: { used: game.used, left: game.quota() - game.used }, recent: [...game.recent] } : {}),
        dead: [...game.dead],
        agreed: [...game.agreed],
        // 死に石を決める段階と、数えて終わったあと：地の持ち主と点
        owner: score ? score.owner : null,
        score: score ? { black: score.black, white: score.white, diff: score.diff } : null,
        // 持ち時間（時計なしは null）。startedAt は手番が始まった時刻（ローカルは端末の時刻、オンラインはサーバーの時刻）
        clock: clockView(game),
        result: game.result ? structuredClone(game.result) : null,
        winner: game.winner,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
    return game.blackSeat ? inColorOrder(view) : view;
}
