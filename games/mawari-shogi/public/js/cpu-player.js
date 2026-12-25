/**
 * CPU の手（DOM に依存しない）
 * まわり将棋は、自分の番にできるのは「振る」だけで、選ぶ場面がない。CPU に強さの段階はなく、振るだけ
 */

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

// おすすめ（オンラインの定義の確かめに使う。いまの番の人は、いつでも振る）
export function suggest(game, seat) {
    return game.phase !== 'end' && game.actors().includes(seat) ? { type: 'roll' } : null;
}

export function runCpuStep(game, seat) {
    const command = suggest(game, seat);
    return command ? game.applyCommand(seat, command) : false;
}
