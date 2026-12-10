/**
 * 席ごとのビュー（画面とオンライン対戦のサーバーが、同じ関数で作る）
 * 答え（隠した並び）は、出題した人と、その回が終わったあとの全員にだけ見せる。シードは入れない
 */

import { configOf } from './game.js';

const legView = (leg, game, seat, ended) => ({
    maker: leg.maker,
    guesser: leg.guesser,
    guesses: leg.guesses.map(g => ({ code: g.code.slice(), hit: g.hit, blow: g.blow })),
    solved: leg.solved,
    done: leg.done,
    secretSet: leg.secret !== null,
    // 出題した人本人か、その回が終わっていれば答えを見せる
    secret: leg.secret && (leg.done || ended || seat === leg.maker) ? leg.secret.slice() : null
});

export function createGameView(game, seat) {
    const ended = game.isOver;
    return {
        mode: game.mode,
        level: game.level,
        config: { ...configOf(game.level) },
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
