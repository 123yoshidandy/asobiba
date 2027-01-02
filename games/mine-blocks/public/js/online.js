/**
 * オンライン対戦モジュール
 * 2〜4人で同じ問題を同時に解き、一番早く解いた人がその問題の勝ち。決めた勝ち数に先に届いた人が優勝
 * 問題は、サーバーから届いた問題番号で各端末が作る（generateGame）。サーバーは開始時刻と結果を扱う
 * 問題が終わると、サーバーは次の問題（next）をすぐに決めて配る。結果画面で想定解を見せながら開始時刻までカウントダウンし、
 * 0になったら全員が同時に次の問題を始める（サーバーからの知らせは待たない）
 *
 * 接続・再接続・参加情報の保存・ping・時計のずれの補正・招待URLは netplay-kit の NetplayClient（js/netplay/）が行い、
 * ここでは画面（参加画面・ロビー・カウントダウン・対戦中のバー・結果画面）を受け持つ
 */

const ONLINE_NAME_KEY = 'mineBlocks.name'; // 次回も同じ名前を使えるように保存する

const net = new NetplayClient({
    serverUrl: getServerUrl(),
    storageKey: 'mineBlocks.online'
});

const onlineState = {
    lobby: null,         // 部屋の状態（参加者・ホスト・設定。部屋に入っていないときは null）
    game: null,          // 対戦の中身（問題・勝ち数・段階。今の試合のものだけ）
    gameMatchId: null,   // game がどの試合のものか
    currentRound: null,  // 盤面に出している問題の番号
    solved: null,        // この端末で解いた問題 { matchId, round }（知らせが届かなかったら送り直す）
    countdownTimer: null,
    invitedRoomCode: null // 招待URLで開いて、まだ入っていない部屋（画面には出さない）
};

// ===== 準備 =====

function setupOnline() {
    elements.onlineName.value = loadOnlineName();

    net.on('joined', (message) => {
        onlineState.invitedRoomCode = null;
        setOnlineRoomUrl(message.roomCode);
    });
    net.on('lobby', (lobby) => {
        onlineState.lobby = lobby;
        // ロビーに戻ったら、前の試合の中身は使わない
        if (lobby.status === 'lobby') onlineState.game = null;
        handleRoomUpdate();
    });
    net.on('state', (state) => {
        // 再戦で新しい試合になったら、盤面の問題の番号を忘れる（前の試合と同じ第1問でも、カウントダウンから始める）
        if (state.matchId !== onlineState.gameMatchId) onlineState.currentRound = null;
        onlineState.game = state.view;
        onlineState.gameMatchId = state.matchId;
        handleRoomUpdate();
        // 切断中に解いた知らせは捨てられるので、つなぎ直して状態が届いたら送り直す
        if (isSolvedUnreported(onlineState.solved, state.matchId, state.view, net.seat)) {
            net.send('solved', { round: onlineState.solved.round });
        }
    });
    net.on('left', cleanupOnline);
    net.on('error', ({ message }) => {
        showOnlineError(message);
        if (!elements.onlineModal.classList.contains('active')) showToast(message);
    });
    net.on('connection', (connected) => {
        if (!connected && isOnlineActive()) showToast('接続が切れました。再接続しています…');
    });

    // 参加画面を × で閉じたら、ホーム（トップ画面）に戻る（招待URLで開いたときも同じ）
    elements.onlineClose.addEventListener('click', () => {
        elements.onlineModal.classList.remove('active');
        if (!isOnlineActive()) {
            // 招待を断ったら、読み込み直しでまた参加画面を出さないように URL から部屋を外す。一覧を取るための接続も閉じる
            if (onlineState.invitedRoomCode) {
                onlineState.invitedRoomCode = null;
                net.setRoomUrl(null);
            }
            net.close();
            showTop();
        }
    });
    elements.onlineCreate.addEventListener('click', () => enterRoom(name => net.createRoom(name)));
    elements.onlineJoin.addEventListener('click', () => joinListedRoom(onlineState.invitedRoomCode));
    elements.onlineRefresh.addEventListener('click', findOnlineRooms);
    elements.onlineInvite.addEventListener('click', shareOnlineInvite);
    elements.onlineWins.addEventListener('change', () => {
        net.setSettings({ winsNeeded: Number(elements.onlineWins.value) });
    });
    elements.onlineStart.addEventListener('click', () => net.start());
    elements.onlineLeave.addEventListener('click', leaveOnline);
    elements.onlineResultLeave.addEventListener('click', leaveOnline);
    // もう一度：全員が押したら、同じ顔ぶれ・同じ勝ち数で次の試合が始まる
    elements.onlineNext.addEventListener('click', () => {
        if (getOnlineStage() !== 'matchEnd') return;
        if (!net.ready(true)) showToast('接続が切れています。つながってから、もう一度押してください');
    });

    // 招待URL（?room=部屋番号）で開いたら、前に入った部屋なら同じ席に戻り、初めてなら参加画面を出す
    const roomCode = NetplayClient.roomCodeFromUrl();
    if (roomCode) {
        if (net.session?.roomCode === roomCode) {
            net.resume().catch(error => showToast(error.message));
        } else {
            onlineState.invitedRoomCode = roomCode;
            openOnline();
        }
    }
}

// オンライン対戦の参加画面を出す（トップ画面の「オンライン対戦」から）。開いたら参加できる部屋の一覧を取る
function openOnline() {
    showOnlineError('');
    renderOnlineModal();
    elements.onlineModal.classList.add('active');
    // 開き直す前に入っていた部屋があれば戻る（別の部屋の招待で開いたときは、招待を優先する）
    if (savedRoomToReturn(net.session, onlineState.invitedRoomCode)) returnToRoom();
    else if (!onlineState.invitedRoomCode) findOnlineRooms();
}

// 参加画面を開いたときに戻る部屋の番号（なければ null）。退出の途中の参加情報と、招待で開いたときは戻らない
function savedRoomToReturn(session, invitedRoomCode) {
    if (!session?.roomCode || session.leaving || invitedRoomCode) return null;
    return session.roomCode;
}

// 前の部屋に戻る。もう入れなければ、一覧を出して理由を書く
async function returnToRoom() {
    elements.onlineRooms.replaceChildren(createRoomNote('前の部屋に戻っています…'));
    try {
        await net.enterSavedRoom();
    } catch (error) {
        if (isOnlineActive() || !elements.onlineModal.classList.contains('active')) return;
        findOnlineRooms();
        showOnlineError(error.message);
    }
}

// 参加できる部屋の一覧を取って出す（開いたときと「一覧を更新」を押したときだけ取る。部屋番号は出さない）
async function findOnlineRooms() {
    const list = elements.onlineRooms;
    list.replaceChildren(createRoomNote('探しています…'));
    // 返事を待つ間に、部屋に入った・参加画面を閉じたなら描かない
    const stale = () => isOnlineActive() || !elements.onlineModal.classList.contains('active');
    try {
        const rooms = await net.listRooms();
        // 対戦中の部屋（観戦できるもの）も取る。取れなくても、入口は使える
        const watchable = rooms.spectatable ? await net.listRooms({ spectate: true }).catch(() => []) : [];
        if (stale()) return;
        elements.onlineWatch.hidden = watchable.length === 0;
        elements.onlineWatchRooms.replaceChildren(...watchable.map(room => createRoomItem(room, true)));
        if (!rooms.length) {
            list.replaceChildren(createRoomNote('待っている部屋はありません'));
            return;
        }
        list.replaceChildren(...rooms.map(room => createRoomItem(room, false)));
    } catch (error) {
        if (!stale()) list.replaceChildren(createRoomNote(error.message));
    }
}

// 一覧の1行。spectate なら観戦で入る
function createRoomItem(room, spectate) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'online-room';
    const host = document.createElement('span');
    host.className = 'online-room-name';
    host.textContent = spectate ? `${room.hostName} の部屋を観戦する` : `${room.hostName} の部屋`;
    const count = document.createElement('span');
    count.className = 'online-room-count';
    count.textContent = `${room.players}/${room.maxPlayers}人`;
    button.append(host, count);
    button.addEventListener('click', () => joinListedRoom(room.roomCode, spectate));
    item.appendChild(button);
    return item;
}

function createRoomNote(text) {
    const item = document.createElement('li');
    item.className = 'online-room-note';
    item.textContent = text;
    return item;
}

// 一覧の部屋か、招待URLの部屋に入る。断られたら（始まった・満員・もうない）、一覧を取り直す
async function joinListedRoom(roomCode, spectate = false) {
    const name = elements.onlineName.value.trim();
    saveOnlineName(name);
    showOnlineError('');
    try {
        await net.enterRoom(roomCode, name, { spectate });
    } catch (error) {
        if (error.fromServer && onlineState.invitedRoomCode) {
            // 招待の部屋に入れなければ、URL から部屋を外して、ふだんの参加画面に戻す
            onlineState.invitedRoomCode = null;
            net.setRoomUrl(null);
        }
        renderOnlineModal();
        showOnlineError(error.message);
        elements.onlineModal.classList.add('active');
        if (!onlineState.invitedRoomCode) findOnlineRooms();
    }
}

function isOnlineActive() {
    return onlineState.lobby !== null;
}

// 観戦しているか（席がなく、盤は操作しない）
function isWatching() {
    return Boolean(onlineState.lobby?.spectator);
}

// 部屋を作る・部屋に入る（名前を保存してから送る）
async function enterRoom(request) {
    const name = elements.onlineName.value.trim();
    saveOnlineName(name);
    showOnlineError('');
    try {
        await request(name);
    } catch (error) {
        showOnlineError(error.message);
        elements.onlineModal.classList.add('active');
    }
}

// 部屋を出る（返事を待たずに画面を片付ける。参加情報は NetplayClient が消す）
function leaveOnline() {
    net.leave();
    cleanupOnline();
}

// ===== 画面の切り替え =====

// 今の試合の中身（前の試合のものが残っていれば null）
function getOnlineGame() {
    const lobby = onlineState.lobby;
    if (!lobby || lobby.status === 'lobby' || onlineState.gameMatchId !== lobby.matchId) return null;
    return onlineState.game;
}

// 画面の段階：'lobby' / 'waiting'（試合の中身を待っている）/ 'playing' / 'roundEnd' / 'matchEnd'
function getOnlineStage() {
    const lobby = onlineState.lobby;
    if (!lobby) return null;
    if (lobby.status === 'lobby') return 'lobby';
    const game = getOnlineGame();
    if (!game) return 'waiting';
    // 試合終了の知らせ（lobby）と最後の問題の結果（state）は、どちらが先に届くか決まっていない。両方がそろうまでは待つ
    if (lobby.status === 'ended') return game.phase === 'roundEnd' ? 'matchEnd' : 'waiting';
    // 最後の問題の結果（次の問題がない）が、試合終了の知らせより先に届いたら、知らせが届くまで待つ
    if (game.phase === 'roundEnd' && !game.next) return 'waiting';
    if (game.phase === 'roundEnd' && !isNextRoundDue(game)) return 'roundEnd';
    return 'playing';
}

// 次の問題の開始時刻を過ぎたか（サーバーは、開始時刻のあとに最初のメッセージが届くまで、前の問題の結果のまま）
function isNextRoundDue(game) {
    return Boolean(game.next) && net.serverNow() >= game.next.startAt;
}

// 今の問題（次の問題の開始時刻を過ぎていれば、まだ誰も解いていない次の問題）
function getOnlineRound() {
    const game = getOnlineGame();
    if (!game) return null;
    if (game.phase !== 'roundEnd' || !isNextRoundDue(game)) return game.round;
    return { ...game.next, results: game.round.results.map(() => null), winner: null, winnerTime: null };
}

// 部屋の状態に合わせて画面を切り替える
function handleRoomUpdate() {
    const stage = getOnlineStage();

    // 部屋に入ったら、トップ画面やチャレンジは閉じる
    hideTop();
    if (challengeState.active) stopChallenge();
    renderOnlineBar();

    if (stage === 'lobby') {
        stopCountdown();
        onlineState.currentRound = null;
        elements.onlineResultModal.classList.remove('active');
        renderOnlineModal();
        elements.onlineModal.classList.add('active');
        return;
    }
    if (stage === 'waiting') return;

    const round = getOnlineRound();
    closeGameModals();
    elements.onlineModal.classList.remove('active');

    // 観戦者は盤を出さず、順位の窓を出し続ける。想定解は試合が終わってから
    if (isWatching()) {
        stopCountdown();
        onlineState.currentRound = round.number;
        if (stage === 'matchEnd') generateGame(round.seed);
        renderOnlineResult();
        if (stage === 'roundEnd') startNextRoundCountdown(getOnlineGame().next);
        return;
    }

    if (stage === 'playing') {
        if (onlineState.currentRound !== round.number) {
            startRoundCountdown(round);
        } else if (round.results[net.seat]) {
            // 降参して、ほかの人を待っている
            renderOnlineResult();
        }
        return;
    }

    // 問題・試合が終わった：盤面がこの問題でなければ作り直してから、結果と想定解を出す
    stopCountdown();
    if (onlineState.currentRound !== round.number || gameState.seed !== round.seed) {
        generateGame(round.seed);
        onlineState.currentRound = round.number;
    }
    renderOnlineResult();
    if (stage === 'roundEnd') startNextRoundCountdown(getOnlineGame().next);
}

// 結果画面で、想定解を見せたまま次の問題の開始時刻までカウントダウンする。0になったら次の問題を始める
function startNextRoundCountdown(next) {
    const startAt = net.toLocalTime(next.startAt);
    elements.onlineNextRound.textContent = `第${next.number}問`;
    elements.onlineNextNumber.textContent = '';
    const tick = () => {
        const remaining = Math.ceil((startAt - Date.now()) / 1000);
        if (remaining <= 0) {
            stopCountdown();
            playCountdownSound(next.number, 'go');
            handleRoomUpdate();
            return;
        }
        // 数字が変わったときだけ書き換え、弾む動きを最初から出し直す（最後の3秒は音でも知らせる）
        const number = elements.onlineNextNumber;
        if (number.textContent !== String(remaining)) {
            number.textContent = remaining;
            number.classList.remove('tick');
            void number.offsetWidth;
            number.classList.add('tick');
            if (remaining <= 3) playCountdownSound(next.number, remaining);
        }
    };
    tick();
    onlineState.countdownTimer = setInterval(tick, 100);
}

// 開始時刻までカウントダウンし、0になったら問題を出す（開始前に問題が見えないよう、盤面はそのとき作る）
function startRoundCountdown(round) {
    stopCountdown();
    elements.onlineResultModal.classList.remove('active');
    const startAt = net.toLocalTime(round.startAt);

    const tick = () => {
        const remaining = Math.ceil((startAt - Date.now()) / 1000);
        if (remaining <= 0) {
            // カウントダウンを見せていたときだけ、開始の音を鳴らす（再接続などで、すでに始まっていた問題では鳴らさない）
            const wasCounting = onlineState.countdownTimer !== null;
            stopCountdown();
            if (wasCounting) playCountdownSound(round.number, 'go');
            onlineState.currentRound = round.number;
            generateGame(round.seed);
            return;
        }
        playCountdownSound(round.number, remaining);
        elements.onlineCountdownNumber.textContent = remaining;
        elements.onlineCountdownRound.textContent = `第${round.number}問`;
        elements.onlineCountdown.hidden = false;
    };
    tick();
    if (onlineState.currentRound !== round.number) {
        onlineState.countdownTimer = setInterval(tick, 100);
    }
}

// カウントダウンの音（数字は 'count'、開始は 'go'）。表示の出し直しで同じ数字を2回鳴らさないよう、鳴らした数字を覚えておく
function playCountdownSound(roundNumber, remaining) {
    const key = `${onlineState.gameMatchId}-${roundNumber}-${remaining}`;
    if (onlineState.lastCountdownSound === key) return;
    onlineState.lastCountdownSound = key;
    music.play(remaining === 'go' ? 'turn' : 'notify');
}

function stopCountdown() {
    clearInterval(onlineState.countdownTimer);
    onlineState.countdownTimer = null;
    elements.onlineCountdown.hidden = true;
}

// ===== 盤面からの通知 =====

// 盤面がすべて埋まった：サーバーに知らせる（勝敗はサーバーに届いた順で決まる）
function onOnlinePuzzleSolved() {
    onlineState.solved = { matchId: onlineState.gameMatchId, round: onlineState.currentRound };
    net.send('solved', { round: onlineState.currentRound });
}

// 解いたのに、サーバーの今の問題に自分の結果がまだないか（二重に届いても、サーバーは黙って捨てる）
function isSolvedUnreported(solved, matchId, game, seat) {
    return Boolean(solved && game?.round) && solved.matchId === matchId && game.phase === 'playing'
        && game.round.number === solved.round && !game.round.results[seat];
}

// 降参：この問題ではもう勝てない。ほかの人が解き終わるのを、想定解を見ながら待つ
function onlineSurrender() {
    if (getOnlineStage() !== 'playing' || onlineState.currentRound === null) return;
    selectBlock(-1);
    clearHoverPreview();
    music.play('lose');
    net.send('surrender', { round: onlineState.currentRound });
}

// ===== 描画 =====

// 参加画面（部屋に入る前）と部屋の画面（ロビー）
function renderOnlineModal() {
    const lobby = onlineState.lobby;
    const inLobby = lobby?.status === 'lobby';
    elements.onlineEntry.hidden = inLobby;
    elements.onlineLobby.hidden = !inLobby;
    // 部屋に入っている間は閉じられない（開き直す入口がないため。出るときは「部屋を出る」）
    elements.onlineClose.hidden = inLobby;
    // 招待URLで開いたときは、その部屋に入るボタンだけを出す
    const invited = Boolean(onlineState.invitedRoomCode);
    elements.onlineJoin.hidden = !invited;
    elements.onlineFind.hidden = invited;
    if (!inLobby) return;

    const isHost = net.isHost();
    const enough = lobby.players.filter(player => !player.left).length >= 2;
    renderPlayerList(elements.onlinePlayers, { showHost: true });
    elements.onlineWins.value = String(lobby.settings.winsNeeded);
    elements.onlineWins.disabled = !isHost;
    elements.onlineStart.hidden = !isHost;
    elements.onlineStart.disabled = !enough;
    elements.onlineLeave.textContent = isWatching() ? '観戦をやめる' : '部屋を出る';
    elements.onlineWaiting.textContent = isHost
        ? (enough ? '' : '2人以上で始められます。招待URLを送ってください')
        : '部屋を作った人が開始するのを待っています';
}

// 参加者の一覧（名前・勝ち数・状態）
function renderPlayerList(list, { showHost = false } = {}) {
    const lobby = onlineState.lobby;
    const game = getOnlineGame();
    const round = getOnlineRound();
    list.innerHTML = '';
    lobby.players.forEach((player, seat) => {
        const item = document.createElement('li');
        item.className = 'online-player';
        item.classList.toggle('is-me', seat === net.seat);
        item.classList.toggle('is-winner', round?.winner === seat && getOnlineStage() !== 'playing');

        const name = document.createElement('span');
        name.className = 'online-player-name';
        name.textContent = player.name + (seat === net.seat ? '（あなた）' : '');
        item.appendChild(name);

        const note = document.createElement('span');
        note.className = 'online-player-note';
        note.textContent = getPlayerNote(player, seat, { showHost });
        item.appendChild(note);

        if (game) {
            const wins = document.createElement('span');
            wins.className = 'online-player-wins';
            wins.textContent = `${game.wins[seat]} / ${game.winsNeeded}勝`;
            item.appendChild(wins);
        }
        list.appendChild(item);
    });
}

function getPlayerNote(player, seat, { showHost }) {
    const result = getOnlineRound()?.results[seat];
    if (player.left) return '退出';
    if (!player.connected) return '切断中';
    if (onlineState.lobby.status === 'ended' && player.ready) return 'もう一度OK';
    if (result?.result === 'surrendered') return '降参';
    if (showHost && seat === onlineState.lobby.hostSeat) return '部屋を作った人';
    return '';
}

// 盤面の上に、全員の名前と勝ち数を出す
function renderOnlineBar() {
    const lobby = onlineState.lobby;
    const game = getOnlineGame();
    const show = Boolean(game);
    elements.onlineBar.hidden = !show;
    if (!show) return;

    const currentRound = getOnlineRound();
    elements.onlineBar.innerHTML = '';
    const round = document.createElement('span');
    round.className = 'online-bar-round';
    round.textContent = `第${currentRound.number}問・${game.winsNeeded}勝先取`;
    elements.onlineBar.appendChild(round);

    lobby.players.forEach((player, seat) => {
        const chip = document.createElement('span');
        chip.className = 'online-chip';
        chip.classList.toggle('is-me', seat === net.seat);
        chip.classList.toggle('is-out', player.left || !player.connected || Boolean(currentRound.results[seat]));
        chip.textContent = `${player.name} ${game.wins[seat]}`;
        elements.onlineBar.appendChild(chip);
    });
}

// 結果画面：問題の勝者と全員の勝ち数、想定解を出す（降参して待っているときも同じ画面）
function renderOnlineResult() {
    const stage = getOnlineStage();
    const round = getOnlineRound();
    const winner = round.winner !== null ? onlineState.lobby.players[round.winner] : null;

    let title;
    let detail = '';
    const watching = isWatching();
    if (stage === 'playing' && watching) {
        title = `第${round.number}問を観戦中`;
        detail = '解いた人が出るのを待っています';
    } else if (stage === 'playing') {
        title = '降参しました';
        detail = 'ほかの人が解き終わるのを待っています';
    } else if (stage === 'matchEnd') {
        title = round.winner === net.seat ? 'あなたの優勝！' : `${winner.name}さんの優勝！`;
        detail = `第${round.number}問を ${formatOnlineTime(round.winnerTime)} で解きました`;
    } else if (winner) {
        title = round.winner === net.seat ? 'あなたの勝ち！' : `${winner.name}さんの勝ち`;
        detail = `${formatOnlineTime(round.winnerTime)} で解きました`;
    } else {
        title = '勝者なし';
        detail = '全員が降参しました';
    }

    elements.onlineResultTitle.textContent = title;
    elements.onlineResultDetail.textContent = detail;
    renderPlayerList(elements.onlineStandings);
    const solution = !watching || stage === 'matchEnd';
    elements.onlineSolutionLabel.hidden = !solution;
    elements.onlineSolutionBoard.hidden = !solution;
    if (solution) renderSolutionBoard(elements.onlineSolutionBoard);

    // 試合の途中は押さなくても次の問題に進むので、ボタンは出さずにカウントダウンを出す。試合が終わったら「もう一度」のボタンを出す
    elements.onlineNext.hidden = watching || stage !== 'matchEnd';
    if (!watching && stage === 'matchEnd') renderRematchButton();
    elements.onlineResultLeave.hidden = !watching && stage === 'roundEnd';
    elements.onlineResultLeave.textContent = watching ? '観戦をやめる' : '部屋を出る';
    elements.onlineNextCountdown.hidden = stage !== 'roundEnd';
    elements.onlineResultModal.classList.add('active');
    playOnlineResultSound(stage, round);
}

// 結果の音：自分が勝てばファンファーレ（優勝なら長いもの）、ほかの人が勝てば下がる音
// 勝者なし（全員が降参）のときは、降参を押したときに鳴らしたので鳴らさない
// 結果画面は部屋の状態が変わるたびに描き直すので、同じ結果では1回だけ鳴らす
function playOnlineResultSound(stage, round) {
    if (stage === 'playing') return; // 降参して待っているとき（降参の音は押したときに鳴らした）
    const key = `${onlineState.gameMatchId}-${round.number}-${stage}`;
    if (onlineState.lastResultSound === key) return;
    onlineState.lastResultSound = key;

    if (isWatching()) {
        music.play('notify');
        return;
    }
    const won = round.winner === net.seat;
    if (stage === 'matchEnd') music.play(won ? 'win' : 'lose');
    else if (round.winner !== null) music.play(won ? 'gain' : 'lose');
}

// 「もう一度」のボタン：押したら、ほかの人を待つ表示にする。退出して1人になったら押せない
function renderRematchButton() {
    const players = onlineState.lobby.players.filter(player => !player.left);
    const me = onlineState.lobby.players[net.seat];
    const button = elements.onlineNext;
    if (players.length < 2) {
        button.textContent = 'もう一度遊べる相手がいません';
        button.disabled = true;
    } else if (me?.ready) {
        const readyCount = players.filter(player => player.ready).length;
        button.textContent = `ほかの人を待っています（${readyCount}/${players.length}人）`;
        button.disabled = true;
    } else {
        button.textContent = 'もう一度';
        button.disabled = false;
    }
}

function formatOnlineTime(ms) {
    return `${(ms / 1000).toFixed(1)}秒`;
}

// ほかのモーダル（クリア・降参・チャレンジ結果）を閉じる
function closeGameModals() {
    elements.clearModal.classList.remove('active');
    elements.surrenderModal.classList.remove('active');
    elements.challengeModal.classList.remove('active');
}

function showOnlineError(message) {
    elements.onlineError.textContent = message;
}

// 画面下に短いお知らせを出す
function showToast(message, duration = 3000) {
    const toast = elements.toast;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => { toast.hidden = true; }, duration);
}

// ===== 招待 =====

// 招待URLを共有する（スマホでは共有シート、パソコンではクリップボードへのコピー）。部屋番号は URL の中にだけ入れ、文字では出さない
async function shareOnlineInvite() {
    const url = net.inviteUrl();
    if (window.matchMedia('(pointer: coarse)').matches && navigator.share) {
        try {
            await navigator.share({ title: 'MINE BLOCKS', text: 'MINE BLOCKS の部屋に招待します', url });
            return;
        } catch (error) {
            if (error?.name === 'AbortError') return; // 自分で共有をやめた。ほかの失敗はコピーに替える
        }
    }
    try {
        await navigator.clipboard.writeText(url);
        showToast('招待URLをコピーしました');
    } catch {
        // コピーできなければ、このページの URL（部屋が入っている）を送ってもらう。URL を文字では出さない
        showToast('コピーできませんでした。このページのURLを送ると、この部屋に招待できます');
    }
}

// URLに部屋番号を入れる（再読み込みしても部屋に戻れる）
function setOnlineRoomUrl(roomCode) {
    net.setRoomUrl(roomCode);
}

// ===== 片付けと保存 =====

// 部屋を出たら、画面を片付けてホーム（トップ画面）に戻る（2回呼ばれても同じ結果になる）
// 「部屋を出る」ボタン・ヘッダーのホーム・サーバーからの退出の知らせの、どれで出ても同じ
function cleanupOnline() {
    if (!isOnlineActive() && onlineState.currentRound === null && elements.onlineBar.hidden) return;
    stopCountdown();
    onlineState.lobby = null;
    onlineState.game = null;
    onlineState.gameMatchId = null;
    onlineState.currentRound = null;
    onlineState.solved = null;

    elements.onlineModal.classList.remove('active');
    elements.onlineResultModal.classList.remove('active');
    renderOnlineBar();
    net.setRoomUrl(null);
    generateGame(createRandomSeed()); // 対戦の盤面を片付ける（エンドレスはトップ画面から選んだときに新しい問題を出す）
    showTop();
}

function loadOnlineName() {
    try {
        return localStorage.getItem(ONLINE_NAME_KEY) || '';
    } catch {
        return '';
    }
}

function saveOnlineName(name) {
    try {
        localStorage.setItem(ONLINE_NAME_KEY, name);
    } catch {
        // 保存できなくても遊べる
    }
}
