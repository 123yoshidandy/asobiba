/**
 * プレイヤーから見たビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る
 * 隠す情報があるのはファントム碁だけ：打つ段階は、相手の石（打とうとして分かったものを除く）・相手の打った点・コウの点を入れない。
 * 観戦する人には石を見せない。reveal は、終局のあとの見返しで途中の局面も全部見せる
 * ビューの席の番号（you・players・current・winner・clock など）は色の順（0：黒、1：白）。画面は色だけを考えればよい
 * ペア碁は、players を組（2つ）にまとめ、pair に組の中の人（members）・組ごとの次に打つ人（up）・自分が組の何番目か（you）を入れる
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
        ...(view.pair ? { pair: { ...view.pair, members: reverse(view.pair.members), up: reverse(view.pair.up) } } : {}),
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

// ファントム碁の打つ段階で、席 seat（null は観戦する人）に見せないものを除く（席は参加者の順）
function hidden(game, view, seat) {
    const hasSeat = seat === 0 || seat === 1;
    const own = hasSeat ? game.stoneOf(seat) : 0;
    const known = hasSeat ? [...game.known[seat]] : [];
    const move = view.lastMove;
    return {
        ...view,
        board: view.board.map((c, sq) => (c && (c === own || known.includes(sq)) ? c : 0)),
        ko: -1,
        known,
        refused: hasSeat && game.current === seat ? [...game.refused] : [],
        lastMove: move && move.sq >= 0 && move.seat !== seat ? { ...move, sq: null } : move,
        events: view.events.filter(e => e.type !== 'bump' || e.seat === seat).map(e => {
            if (e.type !== 'move' || e.seat === seat) return e;
            const { sq, ...rest } = e;
            return rest;
        })
    };
}

// ペア碁の組と打つ順
function pairView(game, seat) {
    const sides = [0, 1];
    return {
        members: sides.map(side => game.membersOf(side).map(id => ({ name: game.players[id].name, isCPU: game.players[id].isCPU }))),
        up: sides.map(side => game.upOf(side) >> 1),
        you: seat === null ? null : seat >> 1
    };
}

export function createGameView(game, seat, { since = 0, reveal = false } = {}) {
    const over = game.isOver();
    const scoring = game.phase === 'scoring';
    const hasSeat = seat !== null && seat !== undefined;
    const pair = Boolean(game.options.pair);
    const mySide = hasSeat ? game.sideOf(seat) : null;
    const score = scoring || (over && game.result?.reason === 'score') ? game.score() : null;
    const view = {
        you: mySide,
        players: pair
            ? [0, 1].map(side => ({ id: side, name: game.sideName(side), isCPU: game.membersOf(side).every(id => game.players[id].isCPU) }))
            : game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        ...(pair ? { pair: pairView(game, hasSeat ? seat : null) } : {}),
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
    const shown = game.options.phantom && game.phase === 'play' && !reveal ? hidden(game, view, seat) : view;
    return game.blackSeat ? inColorOrder(shown) : shown;
}
