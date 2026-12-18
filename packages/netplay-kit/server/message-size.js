/**
 * 送るメッセージの大きさを、API Gateway（WebSocket）の1メッセージの上限（128KB）に収める
 *
 * トランプ系のゲームは、出来事（events）ごとに「その時点の全体の状態」を付けて、ビューに毎回ためた分をすべて入れる。
 * 対戦が進むと 100KB を超え、本番では送信が失敗して画面が止まる（#E2-01）。
 * 画面は、まだ見ていない新しい出来事（seq が大きいもの）だけを再生し、古い出来事は使わない。
 * なので、大きすぎるビューは、出来事を新しい側から入るだけ残して、古い側を捨てる（ゲームごとの直しは要らない）
 */

export const SOFT_LIMIT_BYTES = 100_000;  // これを超えそうなら縮める（上限 128KB に、type・version・serverNow などの余裕を見る）
export const HARD_LIMIT_BYTES = 128 * 1024; // API Gateway の上限

const sizeOf = (message) => Buffer.byteLength(JSON.stringify(message));

// 配列を、新しい側（末尾）の count 件だけにしたメッセージ
function withTail(message, key, count) {
    const list = message.view[key];
    return { ...message, view: { ...message.view, [key]: list.slice(Math.max(0, list.length - count)) } };
}

// 縮められるのは、type が 'state' で、view.events（配列）を持つメッセージだけ。縮めなくてよければ同じものを返す
// 戻り値: { message, shrunk, bytes }（shrunk: 縮めたか。bytes: 縮めたあとの大きさ。events を1件にしても収まらないときは limit を超える）
export function fitMessage(message, limit = SOFT_LIMIT_BYTES) {
    const bytes = sizeOf(message);
    if (bytes <= limit) return { message, shrunk: false, bytes };
    const events = message?.type === 'state' ? message.view?.events : null;
    if (!Array.isArray(events) || events.length <= 1) return { message, shrunk: false, bytes };

    // 残す件数を二分探索する（残す件数が増えるほど大きくなる）。最低1件は残す（最後の出来事が最新の状態）
    let low = 1;
    let high = events.length - 1;
    let best = withTail(message, 'events', 1);
    while (low <= high) {
        const middle = (low + high) >> 1;
        const candidate = withTail(message, 'events', middle);
        if (sizeOf(candidate) <= limit) {
            best = candidate;
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    return { message: best, shrunk: true, bytes: sizeOf(best) };
}
