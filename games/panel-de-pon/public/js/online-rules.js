// オンライン対戦の通信まわりの判断（DOM に依存しない。画面とサーバーの両方で使う）

// 自分のゲームオーバーを、もう一度伝えるか。pending は負けた対戦の番号（結果が届くまで控える）
// 同じ対戦が続いている間だけ送る。終わった対戦・次の対戦へは送らない（二重に届いても、サーバーは対戦中の1回だけを数える）
export function shouldResendLose(pending, lobby) {
    return pending !== null && lobby?.status === 'playing' && lobby.matchId === pending;
}

// 相手の接続がこの時間切れたままなら、勝ち負けなしで対戦をやめられる
export const ABORT_WAIT_MS = 15 * 1000;

// players は部屋の参加者（connected か connectionId と、切れた時刻 disconnectedAt）。now はサーバーの時計
export function canAbort(players, mySeat, now) {
    const others = players.filter((player, seat) => seat !== mySeat && !player.left);
    return others.length > 0 && others.every(player => !(player.connected ?? Boolean(player.connectionId))
        && Number.isFinite(player.disconnectedAt) && now - player.disconnectedAt >= ABORT_WAIT_MS);
}
