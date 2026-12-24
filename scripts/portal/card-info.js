// 札と詳しい表示に出す、人数と時間の目安の文字（画面を持たない部分）。build-site.mjs（node）と info.js（ブラウザ）の両方で読む

// [2] は「2人」、続いた人数は「1〜4人」、飛んでいれば「2・4人」
export const playersText = (players = []) => {
    if (players.length === 0) return '';
    const first = players[0];
    const last = players[players.length - 1];
    if (first === last) return `${first}人`;
    return last - first === players.length - 1 ? `${first}〜${last}人` : `${players.join('・')}人`;
};

// minutes は [短い, 長い]（書いていなければ null）
export const minutesText = (minutes) => {
    if (!minutes) return '';
    return minutes[0] === minutes[1] ? `${minutes[0]}分` : `${minutes[0]}〜${minutes[1]}分`;
};
