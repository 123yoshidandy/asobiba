/**
 * タイムアタックモジュール
 * 続けて5問を解き終えるまでのタイムを競うモード（トップ画面の「タイムアタック」から選ぶ）
 * - 旗なし：降参（旗のボタン）もおすすめの手も使えない。腕だけで解く
 * - お助け1回：1問ごとに「おすすめの手」を1回だけ使える。降参するとそこで終わる（記録は残らない）
 * 5問の問題は、1回ごとに決めた種（runSeed）から決まる（同じ種なら同じ5問）。ベストタイムはこの端末に保存する
 * 最初の問題を出した時刻から時計が進み続け、最後の1問を解いた時点のタイムが記録になる
 */

// 1回で解く問題の数
const ATTACK_PUZZLES = 5;

// モード：assists は1問ごとに使えるおすすめの手の回数、surrender は降参できるか
const ATTACK_MODES = {
    noflag: { label: '旗なし', note: '降参もおすすめの手もなし', assists: 0, surrender: false },
    assist1: { label: 'お助け1回', note: '1問につき、おすすめの手を1回だけ', assists: 1, surrender: true }
};

const ATTACK_BEST_KEY = 'mine-blocks.attack-best';

// タイムアタックの状態
const attackState = {
    active: false,      // タイムアタック中かどうか（結果表示中も含む）
    finished: false,    // 終わった（5問解いた・降参した）かどうか
    mode: null,         // 'noflag' / 'assist1'
    runSeed: 0,         // この回の種（記録の id にも使う）
    seeds: [],          // 5問それぞれの問題番号
    index: 0,           // いま解いている問題の番号（0始まり。解き終えた数でもある）
    assistUsed: 0,      // いまの問題で使ったおすすめの手の回数
    splits: [],         // 解き終えた問題ごとの所要時間（ミリ秒）
    startedAt: 0,       // 始めた時刻
    lastSplitAt: 0,     // 前の問題を解き終えた時刻
    intervalId: null    // 時計の表示を更新するインターバルID
};

// ---- 決まりごと（画面に触れない関数） ----

// 種から5問の問題番号を決める（Math.random は使わない。同じ種なら同じ並び、重なりもなし）
function attackSeeds(runSeed, count = ATTACK_PUZZLES) {
    let state = runSeed >>> 0;
    const seeds = [];
    while (seeds.length < count) {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        const seed = (t ^ (t >>> 14)) >>> 0;
        if (!seeds.includes(seed)) seeds.push(seed);
    }
    return seeds;
}

// ミリ秒を「12.3秒」「1分02.3秒」の形にする（0.1秒の位は切り捨て）
function formatAttackTime(ms) {
    const tenths = Math.floor(Math.max(0, ms) / 100);
    const minutes = Math.floor(tenths / 600);
    const seconds = ((tenths % 600) / 10).toFixed(1);
    return minutes > 0 ? `${minutes}分${seconds.padStart(4, '0')}秒` : `${seconds}秒`;
}

// ベストの更新か（ベストがまだなければ更新）
function isNewBest(best, ms) {
    return !Number.isFinite(best) || ms < best;
}

// いまの問題で、あと何回おすすめの手を使えるか
function attackAssistsLeft(mode, used) {
    return Math.max(0, (ATTACK_MODES[mode]?.assists ?? 0) - used);
}

// ベストタイム（モードごと）。保存できない・壊れているときは、ベストなしとして扱う
function loadAttackBest() {
    try {
        const saved = JSON.parse(localStorage.getItem(ATTACK_BEST_KEY));
        const best = {};
        Object.keys(ATTACK_MODES).forEach(mode => {
            if (Number.isFinite(saved?.[mode]) && saved[mode] > 0) best[mode] = saved[mode];
        });
        return best;
    } catch {
        return {};
    }
}

function saveAttackBest(mode, ms) {
    try {
        localStorage.setItem(ATTACK_BEST_KEY, JSON.stringify({ ...loadAttackBest(), [mode]: ms }));
    } catch {
        // 保存できなくても、遊ぶのには困らない
    }
}

// ---- 画面 ----

function setupAttack() {
    elements.topAttack.addEventListener('click', openAttackPicker);
    elements.attackPickerClose.addEventListener('click', closeAttackPicker);
    elements.attackPicker.addEventListener('click', e => {
        if (e.target === elements.attackPicker) closeAttackPicker();
    });
    elements.attackPicker.querySelectorAll('[data-attack-mode]').forEach(button => {
        button.addEventListener('click', () => {
            closeAttackPicker();
            hideTop();
            startAttack(button.dataset.attackMode);
        });
    });
    elements.attackRetryButton.addEventListener('click', () => startAttack(attackState.mode));
    elements.attackExitButton.addEventListener('click', goToTop);
}

// モードの選択を開く（ベストタイムも見せる）
function openAttackPicker() {
    const best = loadAttackBest();
    elements.attackPicker.querySelectorAll('[data-attack-best]').forEach(el => {
        const ms = best[el.dataset.attackBest];
        el.textContent = ms ? `ベスト ${formatAttackTime(ms)}` : 'ベストなし';
    });
    elements.attackPicker.classList.add('active');
}

function closeAttackPicker() {
    elements.attackPicker.classList.remove('active');
}

// タイムアタックを始める（問題は毎回新しい種から決める）
function startAttack(mode) {
    if (!ATTACK_MODES[mode]) return;
    const runSeed = createRandomSeed();
    const now = Date.now();
    Object.assign(attackState, {
        active: true, finished: false, mode, runSeed, seeds: attackSeeds(runSeed),
        index: 0, assistUsed: 0, splits: [], startedAt: now, lastSplitAt: now
    });
    dropPause();
    elements.clearModal.classList.remove('active');
    elements.attackModal.classList.remove('active');

    generateGame(attackState.seeds[0]);
    updateModeDisplay();
    updateAttackDisplay();

    clearInterval(attackState.intervalId);
    attackState.intervalId = setInterval(updateAttackDisplay, 100);
}

// 止める（時計を止め、エンドレスの表示に戻す）
function stopAttack() {
    clearInterval(attackState.intervalId);
    attackState.intervalId = null;
    attackState.active = false;
    dropPause();
    elements.attackModal.classList.remove('active');
    updateModeDisplay();
}

// タイムアタックをやめてエンドレスに戻る（前の問題には戻らず、新しい問題にする）
function exitAttack() {
    stopAttack();
    generateGame(createRandomSeed());
}

// 1問解いたとき：区間のタイムを残し、5問目なら終わり、そうでなければ次の問題へ
function onAttackPuzzleSolved() {
    if (attackState.finished) return;
    const now = Date.now();
    attackState.splits.push(now - attackState.lastSplitAt);
    attackState.lastSplitAt = now;
    attackState.index++;

    if (attackState.index >= ATTACK_PUZZLES) {
        finishAttack(true);
        return;
    }
    attackState.assistUsed = 0;
    generateGame(attackState.seeds[attackState.index]);
    updateAttackDisplay();
    spawnConfetti(24); // すぐ次の問題に進むので、紙吹雪だけ出す
    music.play('gain');
}

// 降参（お助け1回だけ。旗なしではボタンが押せない）：そこで終わりにする
function surrenderAttack() {
    if (attackState.finished || !ATTACK_MODES[attackState.mode]?.surrender) return;
    finishAttack(false);
}

// おすすめの手を使った（assist.js から、光らせたときに呼ぶ）
function useAttackAssist() {
    attackState.assistUsed++;
    elements.assistButton.disabled = true;
    updateAttackDisplay();
}

// 終わる：クリアなら記録と演出のあとに結果を出し、降参なら、すぐ結果を出す
function finishAttack(completed) {
    clearInterval(attackState.intervalId);
    attackState.intervalId = null;
    attackState.finished = true;
    selectBlock(-1);
    clearHoverPreview();
    updateAttackDisplay();

    const total = Date.now() - attackState.startedAt;
    const best = loadAttackBest()[attackState.mode];
    const newBest = completed && isNewBest(best, total);
    if (newBest) saveAttackBest(attackState.mode, total);

    // ログインしていれば、クリアを勝ち・降参を負けとして記録する（同じ回は1回だけ数える）
    recordLocalResult(`mine-blocks-attack-${attackState.mode}-${attackState.runSeed}`, completed ? 'win' : 'loss');

    const mode = ATTACK_MODES[attackState.mode];
    elements.attackResultTitle.textContent = completed ? 'タイムアタック クリア！' : 'ギブアップ';
    elements.attackResultMode.textContent = `${mode.label}：${mode.note}`;
    elements.attackResultTime.textContent = completed ? formatAttackTime(total) : `${attackState.index}/${ATTACK_PUZZLES}問`;
    const bestMs = newBest ? total : best;
    elements.attackResultBest.textContent = newBest ? '自己ベスト更新！'
        : bestMs ? `ベスト ${formatAttackTime(bestMs)}` : '';
    elements.attackResultBest.classList.toggle('is-new-best', newBest);
    elements.attackResultSplits.replaceChildren(...attackState.splits.map((ms, i) => {
        const chip = document.createElement('span');
        chip.textContent = `${i + 1}問目 ${formatAttackTime(ms)}`;
        return chip;
    }));

    if (completed) {
        celebrateClear(() => elements.attackModal.classList.add('active'));
    } else {
        elements.attackModal.classList.add('active');
        music.play('lose');
    }
}

// 時計・問題の番号・おすすめの手の残りの表示を更新する
function updateAttackDisplay() {
    if (!attackState.active) return;
    const mode = ATTACK_MODES[attackState.mode];
    const elapsed = attackState.finished ? attackState.lastSplitAt - attackState.startedAt : timedNow() - attackState.startedAt;
    elements.attackTime.textContent = formatAttackTime(elapsed);
    elements.attackProgress.textContent = `${Math.min(attackState.index + 1, ATTACK_PUZZLES)}/${ATTACK_PUZZLES}`;
    elements.attackAssistStat.hidden = mode.assists === 0;
    elements.attackAssistLeft.textContent = attackAssistsLeft(attackState.mode, attackState.assistUsed);
}
