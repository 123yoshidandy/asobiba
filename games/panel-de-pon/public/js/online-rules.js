// オンライン対戦の通信まわりの判断（DOM に依存しない。画面とサーバーの両方で使う）

// 自分のゲームオーバーを、もう一度伝えるか。pending は負けた対戦の番号（結果が届くまで控える）
// 同じ対戦が続いている間だけ送る。終わった対戦・次の対戦へは送らない（二重に届いても、サーバーは対戦中の1回だけを数える）
export function shouldResendLose(pending, lobby) {
    return pending !== null && lobby?.status === 'playing' && lobby.matchId === pending;
}
