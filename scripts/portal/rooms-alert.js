// 部屋ができたときの知らせの判定と文（画面に触れない。画面へのつなぎは rooms.js。node のテストでも読む）

export const VISIBLE_POLL_MS = 10000;
export const HIDDEN_POLL_MS = 30000;        // 裏に回っている間（通知をオンにした人だけ）
export const HIDDEN_LIMIT_MS = 30 * 60000;  // 裏に回ってからこの時間がたったら、問い合わせをやめる
export const ALERT_COOLDOWN_MS = 30000;     // 音・通知を続けて鳴らさない間
const SEEN_LIMIT = 300;

// 次の問い合わせまでの間隔。null は問い合わせない
export const pollDelay = ({ visible, notify, hiddenFor = 0 }) => {
    if (visible) return VISIBLE_POLL_MS;
    return notify && hiddenFor < HIDDEN_LIMIT_MS ? HIDDEN_POLL_MS : null;
};

// 同じ部屋の見分け（ゲームを変えても、同じ部屋として扱う）
export const roomKey = (room) => `${room.roomCode}:${room.createdAt ?? ''}`;

// 自分の部屋：作った人の名前が自分の名前か、この端末に参加情報がある
export const isOwnRoom = (room, { name = '', hasSession = () => false } = {}) =>
    (name !== '' && room.hostName === name) || hasSession(room.roomCode);

// 前に見ていない部屋を返す。最初に読めた一覧は、知らせない。読めなかった（null）ときは何も変えない
export function createRoomWatch() {
    let seen = null;
    return (rooms) => {
        if (!Array.isArray(rooms)) return [];
        const first = seen === null;
        seen ??= new Set();
        const fresh = rooms.filter((room) => !seen.has(roomKey(room)));
        for (const room of fresh) seen.add(roomKey(room));
        for (const key of seen) {
            if (seen.size <= SEEN_LIMIT) break;
            seen.delete(key);
        }
        return first ? [] : fresh;
    };
}

export const canAlert = (lastAt, now) => lastAt === null || now - lastAt >= ALERT_COOLDOWN_MS;

// 知らせの文。rooms は新しい順で1件以上
export const noticeText = (rooms, names) => ({
    title: `${names[rooms[0].game]}の部屋ができました`,
    body: `${rooms[0].hostName || 'だれか'} の部屋${rooms.length > 1 ? `（ほか${rooms.length - 1}件）` : ''}`
});

// 端末の通知が使えるか：'ok'・'denied'・'ios-home'（iPhone はホーム画面に足したときだけ）・'unsupported'
export const notifySupport = ({ hasNotification, hasServiceWorker, permission, ios, standalone }) => {
    if (ios && !standalone) return 'ios-home';
    if (!hasNotification || !hasServiceWorker) return 'unsupported';
    return permission === 'denied' ? 'denied' : 'ok';
};

// 通知についての説明。detail は設定の窓に出す長いほう
export const notifyNote = (support, { on = false, ios = false, detail = false } = {}) => {
    if (support === 'denied') return '通知が許可されていません。ブラウザや端末の設定で許可してください';
    if (support === 'ios-home') return detail ? 'iPhone・iPad の通知は、ホーム画面に追加した「あそびば」から開いたときだけ使えます（iOS 16.4 以降）' : '';
    if (support !== 'ok') return detail ? 'この端末・ブラウザでは、通知を使えません' : '';
    if (!detail) return on ? '閉じている間は、通知は届きません' : '';
    return ios
        ? 'このページを開いている間の通知です。iPhone・iPad では、ほかのアプリに移ると確認が止まるため、裏に回っている間はほとんど届きません。閉じている間は届きません'
        : 'このページを開いている間の通知です。裏に回っても確かめますが、端末やブラウザがページを止めると届きません（スマホでは数分で止まることがあります）。裏に回って30分で確認をやめます。閉じている間は届きません';
};
