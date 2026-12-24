/**
 * 席ごとのビュー（画面とオンライン対戦のサーバーが、同じ関数で作る）
 * 答え（隠した並び）と、嘘の回・本当の数は、出題した人と、その回が終わったあとの対局者にだけ見せる。
 * 席が null の観戦者には、対局が終わるまで見せない。シードは入れない
 */

const legView = (leg, game, seat, ended) => {
    // 出題した人本人か、その回が終わっていれば、答えと嘘を見せる
    const open = ended || (seat !== null && (leg.done || seat === leg.maker));
    return {
        maker: leg.maker,
        guesser: leg.guesser,
        guesses: leg.guesses.map(g => ({ code: g.code.slice(), hit: g.hit, blow: g.blow, ...(open && g.truth && { truth: { ...g.truth } }) })),
        solved: leg.solved,
        done: leg.done,
        secretSet: leg.secret !== null,
        secret: leg.secret && open ? leg.secret.slice() : null,
        lieAt: open && game.lie ? leg.lieAt : null
    };
};

export function createGameView(game, seat) {
    const ended = game.isOver;
    return {
        mode: game.mode,
        level: game.level,
        lie: game.lie,
        config: { ...game.config },
        custom: { ...game.custom },
        viewer: seat,
        players: game.players.map(player => ({ name: player.name })),
        phase: game.phase,
        current: game.current,
        legIndex: game.legIndex,
        legCount: game.legs.length,
        // 終わった回（答えつき）と、今の回
        legs: game.legs.map(leg => legView(leg, game, seat, ended)),
        leg: legView(game.leg, game, seat, ended),
        tries: game.players.map((_, s) => game.triesOf(s)),
        result: game.result ? { winners: game.result.winners.slice(), tries: game.result.tries.slice(), abandoned: Boolean(game.result.abandoned) } : null,
        commandCount: game.commands.length
    };
}
