/**
 * 抜けた席を CPU が引き継ぐ onPlayerGone を作る
 *
 *   onPlayerGone: cpuTakesOver(),
 *   onPlayerGone: cpuTakesOver({ cpuLevel: 'normal' }),
 *   onPlayerGone: cpuTakesOver({ isOver: (game) => game.phase === 'over' }),
 *
 * reason が 'left' 以外（切断）は、戻ってくるかもしれないので何もしない（ctx.ignore()）。
 * 終局済みも何もしない。そうでなければ ctx.game.players[seat].isCPU = true にする。
 * 切断したまま戻らない席を残った人が CPU に替える（takeoverSeat）ときも、
 * サーバーは reason: 'left'（と takeover: true）で呼ぶので、同じ書き方で動く
 *
 * オプション（すべて省略可）:
 *   isOver:   終局かどうか。関数 (game) => boolean、または game のプロパティ／メソッド名の文字列。
 *             省略すると game.isOver を見る（isOver() のメソッドでも isOver のプロパティでもよい）
 *   cpuLevel: CPU にした席の cpuLevel。文字列、または (game, seat, settings) => 文字列（settings は部屋の今の設定。省略すると触らない）
 *   onLeave:  自分で部屋を出たとき（takeover でないとき）に、CPU の代わりにする処理 (game, seat) => boolean。
 *             投了などで終局させたら true を返す。false なら、いつもどおり CPU が引き継ぐ。
 *             使うゲームは、定義に leaveEffect: 'resign' も書く（退出の確認の文が「あなたの負け」になる）
 */

export function cpuTakesOver({ isOver, cpuLevel, onLeave } = {}) {
    const finished = toFinished(isOver);
    return function onPlayerGone(ctx, { seat, reason, takeover }) {
        if (reason !== 'left' || finished(ctx.game)) return ctx.ignore();
        if (!takeover && onLeave?.(ctx.game, seat)) return;
        const player = ctx.game.players[seat];
        player.isCPU = true;
        if (cpuLevel !== undefined) player.cpuLevel = typeof cpuLevel === 'function' ? cpuLevel(ctx.game, seat, ctx.settings) : cpuLevel;
    };
}

function toFinished(isOver) {
    if (typeof isOver === 'function') return isOver;
    const key = typeof isOver === 'string' ? isOver : 'isOver';
    return (game) => (typeof game[key] === 'function' ? Boolean(game[key]()) : Boolean(game[key]));
}
