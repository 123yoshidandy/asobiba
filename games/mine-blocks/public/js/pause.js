/**
 * 一時停止モジュール
 * 時間を競う遊び方（チャレンジ・タイムアタック）は、画面が隠れたら時間を止め、「続ける」を押して再開する
 * 止めている間は画面全体を覆い、盤もピースも見えないようにする（考える時間を稼げないように）
 */

let pausedAt = 0; // 止めた時刻（ミリ秒）。0 なら止めていない

// 時間の計算に使う「いま」。止めている間は、止めた時刻のまま進まない
function timedNow() {
    return pausedAt || Date.now();
}

// 時計が進んでいるか（結果を出したあとは含まない）
function isTimedRunning() {
    return isChallengeRunning() || (attackState.active && !attackState.finished);
}

function pauseTimed() {
    if (pausedAt || !isTimedRunning()) return;
    pausedAt = Date.now();
    selectBlock(-1);
    clearHoverPreview();
    document.getElementById('pauseModal').classList.add('active');
}

// 再開する：止めていた長さだけ、締め切りと始めた時刻を後ろへずらす
function resumeTimed() {
    if (!pausedAt) return;
    const held = Date.now() - pausedAt;
    challengeState.deadline += held;
    attackState.startedAt += held;
    attackState.lastSplitAt += held;
    dropPause();
}

// 止めた状態を捨てる（やめる・始め直すとき）
function dropPause() {
    pausedAt = 0;
    document.getElementById('pauseModal').classList.remove('active');
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseTimed();
});
// 窓が見えたまま操作がほかに移ったときも止める
window.addEventListener('blur', pauseTimed);
document.getElementById('pauseResume').addEventListener('click', resumeTimed);
