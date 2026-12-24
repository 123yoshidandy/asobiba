// netplay-kit 1.40.1（36f7f3712）からコピーしたファイル。ここでは直さず、netplay-kit で直してから同期する
/**
 * オンライン対戦のサーバーとの通信（画面側、ゲームに共通の部分）
 * 接続・再接続・参加情報の保存・ping・時計のずれの補正・送信・招待URL・イベント通知を行う。画面の描画はしない
 *
 * 普通の <script> で読み込むと window.NetplayClient になる。ES モジュールからは netplay-client.mjs を import する
 *
 * 使い方:
 *   const net = new NetplayClient({ serverUrl, storageKey: 'mineBlocks.online' });
 *   net.on('lobby', (lobby) => ...);       // 部屋の状態（対戦中も、参加者が変わるたびに届く）
 *   net.on('state', (state) => ...);       // 自分のビュー（CPU の手は cpuStepDelayMs ごとに順に届く）
 *   net.on('relay', (message) => ...);     // ゲーム独自のメッセージは type 名で受け取る
 *   await net.createRoom('あお');                       // 部屋はすべて公開（listRooms の一覧に載る）
 *   const rooms = await net.listRooms();               // 入れる公開の部屋の一覧（{ spectate: true } で観戦できる部屋）
 *   await net.spectate(roomCode, 'あか');               // 観戦で入る（席を持たず、操作は送れない）
 *   net.send('solved', { round: 1 });
 */

(function () {
    const DEFAULT_PING_INTERVAL_MS = 5 * 60 * 1000; // API Gateway は10分間何も送らないと切るので、その前に送る
    const DEFAULT_PONG_TIMEOUT_MS = 10000;           // ping を送ってこの間何も受け取らなければ、切れたとみなす（Lambda の初回起動の遅れより長く）
    const DEFAULT_RECONNECT_DELAY_MS = 2000;
    const DEFAULT_REJOIN_TIMEOUT_MS = 10000;         // つなぎ直しの join の返事を待つ時間（過ぎたら送り直す）
    const RETRYABLE_CODES = ['busy', 'internal'];    // 時間を置けば通る断り
    const MAX_RECONNECT_DELAY_MS = 30000;
    const AWAKE_IDLE_MS = 10 * 60 * 1000;            // 対戦中でも、この間何も届かなければ、画面が消えるのを止めない（置きっぱなしで電池を使わない）
    const LEAVE_TIMEOUT_MS = 1500;                   // 退出の返事を待つ時間（届かなくても片付ける）
    const JOIN_TIMEOUT_MS = 10000;                   // enterRoom が参加の返事を待つ時間
    const LEAVE_ATTEMPTS = 3;                        // 接続が切れているときの退出で、つなぎ直して知らせる回数（続けて失敗したら、参加情報を消して終える）
    const LEAVE_ATTEMPT_TIMEOUT_MS = 5000;           // 1回ごとに待つ時間（つなぐ・参加する・退出の返事）
    const LIST_TIMEOUT_MS = 10000;                   // listRooms が一覧の返事を待つ時間
    const DEFAULT_SYNC_IDLE_MS = 10000;              // 部屋にいて lobby・state がこの間届かなければ、版を添えた ping で取りこぼしを確かめる
    const SESSION_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000; // 保存した参加情報を使う期限（サーバーの部屋の期限と同じ2日。過ぎたものは読まずに捨てる。番号が使い回された他人の部屋に入らないため）
    const SESSION_TOUCH_MS = 60 * 60 * 1000;         // 部屋にいる間は、これだけ経つたびに保存した時刻を更新する（遊び続けている部屋の参加情報を期限で捨てないため）
    const SHARED_SESSION_KEY_PREFIX = 'netplay.session.'; // 参加情報は全ゲームで共有する（部屋番号ごと。ゲームを変えたあと、別のゲームの画面でも同じ席に戻れるように）

    // 退出せずに閉じた部屋の、期限の切れた共有の参加情報をまとめて消す（番号をもう一度読むまで残り続けないように）
    function purgeSharedSessions() {
        try {
            const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
                .filter(key => key?.startsWith(SHARED_SESSION_KEY_PREFIX));
            keys.forEach(key => {
                const savedAt = JSON.parse(localStorage.getItem(key) || 'null')?.savedAt;
                if (typeof savedAt === 'number' && Date.now() - savedAt > SESSION_MAX_AGE_MS) localStorage.removeItem(key);
            });
        } catch {
            // 読めない保存は、そのままにする
        }
    }

    class NetplayClient {
        // serverUrl: 接続先（NetplayClient.resolveServerUrl で決めるとよい）
        // storageKey: 参加情報を保存する localStorage のキー（ゲームごとに変える）
        // game: この画面のゲームの名前（省略すると、接続先の ?game= から取る。lobby の game と違う部屋になったら 'gameChanged' を出す）
        // cpuStepDelayMs: cpu: true の state を、この間隔で順に届ける（0 ならすぐ届ける）
        //   手ごとに変えるなら (next, previous) => ms を渡す（next はこれから見せる state、previous は直前に見せた state か null）
        // pongTimeoutMs: ping を送ってこの間何も届かなければ、接続を捨ててつなぎ直す（0 なら確かめない）
        // syncIdleMs: 部屋にいて lobby・state がこの間届かなければ、取りこぼしがないかサーバーに確かめる（0 なら確かめない）
        constructor({ serverUrl, storageKey, game = '', pingIntervalMs = DEFAULT_PING_INTERVAL_MS, syncIdleMs = DEFAULT_SYNC_IDLE_MS,
            reconnectDelayMs = DEFAULT_RECONNECT_DELAY_MS, cpuStepDelayMs = 0, roomParam = 'room', keepParams = ['server'],
            pongTimeoutMs = DEFAULT_PONG_TIMEOUT_MS, rejoinTimeoutMs = DEFAULT_REJOIN_TIMEOUT_MS, protocol = 1 } = {}) {
            this.protocol = protocol;          // この画面が分かる、ゲームの通信の形の番号（定義の protocol と合わせる）
            this.outdated = false;             // サーバーのほうが新しい形だと分かった
            this.serverUrl = serverUrl;
            this.storageKey = storageKey;
            this.game = game || NetplayClient.gameOfUrl(serverUrl) || '';
            this.pingIntervalMs = pingIntervalMs;
            this.pongTimeoutMs = pongTimeoutMs;
            this.pongTimer = null;             // ping の返事（か、ほかの何か）を待っている間のタイマー
            this.rejoinTimeoutMs = rejoinTimeoutMs;
            this.rejoinTimer = null;
            this.rejoining = false;            // つなぎ直しの join の返事を待っている（送り直しの間も）
            this.rejoinFailures = 0;           // 送り直した回数（間隔を伸ばすのに使う）
            this.awaitingRejoin = false;       // 切れてから、まだ部屋に戻れていない
            this.syncIdleMs = syncIdleMs;
            this.reconnectDelayMs = reconnectDelayMs;
            this.cpuStepDelayMs = cpuStepDelayMs;
            this.roomParam = roomParam;
            this.keepParams = keepParams;    // 招待URLに残す項目（接続先の ?server= など）

            purgeSharedSessions();
            this.listeners = new Map();
            this.socket = null;
            this.session = this.loadSession(); // { roomCode, token, seat, name, spectator, leaving? }
            // 自動で前の部屋につなぎ直すか（退出の途中の参加情報・戻れなかったあとの入口では、ひとりでに戻らない）
            this.autoRejoin = !this.session?.leaving;
            this.lobby = null;                 // 最後に届いた部屋の状態（部屋に入っていなければ null）
            this.seat = this.session?.seat ?? null;
            this.matchId = null;
            this.clockOffset = 0;              // サーバーの時計 - 端末の時計
            this.bestRoundTrip = Infinity;     // 一番速かった ping の往復時間（この時の補正を信用する）
            this.stateQueue = [];
            this.stateTimer = null;
            this.lastStateAt = 0;
            this.lastState = null;             // 直前に見せた state（cpuStepDelayMs が関数のときに渡す）
            this.nextDelay = null;             // 次の CPU の手を待たせる時間（関数は1手に1回だけ呼ぶ）
            this.pingTimer = null;
            this.syncTimer = null;
            this.wakeLock = null;              // 対戦中に画面を消さない印（keepAwake）
            this.awakeTimer = null;
            this.reconnectTimer = null;
            this.isLeaving = false;
            this.pendingName = null;
            this.joiningRoomCode = null;       // 最後に参加を頼んだ部屋番号
            this.lastVersion = -Infinity;      // 最後に受け取った lobby・state の部屋の版

            // スマホのスリープから戻ったら、待たずにつなぎ直す。つながったままに見える接続は、ping を送って確かめる
            this.disposed = false;
            this.reconnectFailures = 0;        // つなぎ直しが続けて失敗した回数（間隔を伸ばすのに使う）
            this.onVisibilityChange = () => {
                if (document.visibilityState !== 'visible') return;
                this.keepAwake(); // 裏に回ると端末が放すので、戻ったら取り直す
                if (this.isOpen()) {
                    this.clearPongTimer(); // 裏にいた間の待ち時間は数えない
                    this.ping();
                } else if (this.session) {
                    this.reconnect();
                }
            };
            if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibilityChange);
        }

        // 部屋番号の形（数字4桁）。前後の空白は無視する。サーバーの ROOM_CODE_LENGTH と同じにする
        static isRoomCode(code) {
            return new RegExp(`^\\d{${NetplayClient.ROOM_CODE_LENGTH}}$`).test(String(code ?? '').trim());
        }

        // 手元のページか（localhost・127.0.0.1・file:）。接続先を決める画面側の部品は、みなこの判定を使う
        static isLocalPage() {
            return typeof location !== 'undefined' && (['localhost', '127.0.0.1'].includes(location.hostname) || location.protocol === 'file:');
        }

        // URL の ?server=・?stats= で指定した接続先。手元のページではどこでも、公開のページでは手元（localhost・127.0.0.1）のサーバーだけを受け付ける
        // （公開のページのリンクで、よそのサーバーの部屋や記録を見せられないように）。なければ・受け付けなければ null
        static overrideParam(name) {
            if (typeof location === 'undefined') return null;
            const value = new URLSearchParams(location.search).get(name);
            if (!value) return null;
            if (NetplayClient.isLocalPage()) return value;
            try {
                return ['localhost', '127.0.0.1'].includes(new URL(value).hostname) ? value : null;
            } catch {
                return null;
            }
        }

        // ?server=ws://... で接続先を変えられる（公開のページでは手元のサーバーだけ）。手元（localhost）で開いたときはテスト用サーバーにつなぐ
        static resolveServerUrl({ deployed, local = 'ws://localhost:8787' }) {
            if (typeof location === 'undefined') return deployed;
            const override = NetplayClient.overrideParam('server');
            if (override) return override;
            if (NetplayClient.isLocalPage()) return local;
            return deployed;
        }

        // 接続先の ?game=（ゲームの名前）。取れなければ null
        static gameOfUrl(serverUrl) {
            try {
                return new URL(serverUrl).searchParams.get('game');
            } catch {
                return null;
            }
        }

        // ===== イベント =====

        // type: 'joined' / 'lobby' / 'state' / 'error' / 'left' / 'stamp' / 'pong' / 'connection'（true/false）
        //       / 'seatTaken'（席が CPU に替わった）/ 'roomLost'（切れている間に部屋がなくなった・席を外された）
        //       / 'gameChanged'（部屋のゲームが変わった）/ 'outdated'（サーバーの通信の形が新しく、読み込み直しが要る）/ 'message'（すべてのメッセージ）/ ゲーム独自のメッセージの type
        on(type, listener) {
            if (!this.listeners.has(type)) this.listeners.set(type, new Set());
            this.listeners.get(type).add(listener);
            return () => this.listeners.get(type).delete(listener);
        }

        emit(type, payload) {
            this.listeners.get(type)?.forEach(listener => listener(payload));
        }

        // ===== 接続 =====

        connect() {
            const attempt = new Promise((resolve, reject) => {
                if (!this.serverUrl) {
                    reject(new Error('オンライン対戦のサーバーが設定されていません'));
                    return;
                }
                const socket = new WebSocket(this.serverUrl);
                this.socket = socket;
                socket.addEventListener('open', () => {
                    this.reconnectFailures = 0;
                    this.emit('connection', true);
                    this.startPing();
                    resolve();
                });
                socket.addEventListener('error', () => reject(new Error('サーバーに接続できませんでした')));
                socket.addEventListener('message', (event) => {
                    if (this.socket !== socket) return; // 捨てた接続に遅れて届いたものは、使わない
                    this.clearPongTimer();
                    let message;
                    try {
                        message = JSON.parse(event.data);
                    } catch {
                        return;
                    }
                    this.receive(message);
                });
                socket.addEventListener('close', () => {
                    if (this.socket !== socket) return;
                    this.stopPing();
                    this.awaitingRejoin = Boolean(this.session);
                    this.emit('connection', false);
                    // 部屋に入っていれば、少し待ってつなぎ直す（スマホのスリープや、API Gateway の2時間の上限で切れたとき）
                    if (!this.isLeaving && this.session) this.scheduleReconnect();
                });
            });
            // 接続の途中でもう一度つながないよう、いまの接続の Promise を覚える（ensureConnected が待つ）
            this.connecting = attempt;
            const done = () => { if (this.connecting === attempt) this.connecting = null; };
            attempt.then(done, done);
            return attempt;
        }

        // 返事のない接続を捨てて、つなぎ直す（close の知らせを待たない。あとから届く close・message は無視する）
        dropSocket() {
            const socket = this.socket;
            if (!socket || !this.isOpen()) return;
            this.socket = null;
            this.stopPing();
            socket.close();
            this.awaitingRejoin = Boolean(this.session);
            this.emit('connection', false);
            if (!this.isLeaving && this.session) this.reconnect();
        }

        clearPongTimer() {
            clearTimeout(this.pongTimer);
            this.pongTimer = null;
        }

        // つなぎ直しの間隔は、続けて失敗するたびに倍にする（最大 MAX_RECONNECT_DELAY_MS。reconnectDelayMs がそれより長ければそちら）
        scheduleReconnect() {
            clearTimeout(this.reconnectTimer);
            if (this.disposed) return;
            const delay = Math.min(this.reconnectDelayMs * 2 ** this.reconnectFailures, Math.max(this.reconnectDelayMs, MAX_RECONNECT_DELAY_MS));
            this.reconnectTimer = setTimeout(() => this.reconnect(), delay);
        }

        clearReconnectTimer() {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }

        async reconnect() {
            this.clearReconnectTimer();
            if (this.disposed || this.isLeaving || !this.autoRejoin || !this.session || this.isOpen() || this.isConnecting()) return;
            try {
                await this.connect();
                this.sendRejoin();
            } catch {
                this.reconnectFailures++;
                this.scheduleReconnect();
            }
        }

        // つなぎ直したあとの join。返事がないか、混み合っていれば、間を伸ばしながら送り直す
        // （送れないのは切れているときで、そのときは close のほうでつなぎ直す）
        sendRejoin() {
            clearTimeout(this.rejoinTimer);
            if (this.disposed || this.isLeaving || !this.session || !this.isOpen()) return;
            this.rejoining = true;
            this.request({ action: 'join', roomCode: this.session.roomCode, token: this.session.token });
            this.rejoinTimer = setTimeout(() => this.retryRejoin(), this.rejoinTimeoutMs);
        }

        retryRejoin() {
            clearTimeout(this.rejoinTimer);
            const delay = Math.min(this.reconnectDelayMs * 2 ** this.rejoinFailures, Math.max(this.reconnectDelayMs, MAX_RECONNECT_DELAY_MS));
            this.rejoinFailures++;
            this.rejoinTimer = setTimeout(() => this.sendRejoin(), delay);
        }

        stopRejoin() {
            clearTimeout(this.rejoinTimer);
            this.rejoinTimer = null;
            this.rejoining = false;
        }

        // 部屋の操作を送ってよいか（つながっていて、切れたあとなら部屋に戻れている）
        isReady() {
            return this.isOpen() && !this.awaitingRejoin;
        }

        // この NetplayClient を捨てる（つなぎ直しをやめ、タイマーと visibilitychange を外し、つないでいれば閉じる）
        // 参加情報（session）は消さない（次の起動で戻れるように）。部屋を出る手続きの最中なら、その手続きが終わるまで接続は閉じない
        dispose() {
            this.disposed = true;
            if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', this.onVisibilityChange);
            this.clearReconnectTimer();
            if (this.isLeaving || this.leavingOffline) return;
            this.close();
        }

        isOpen() {
            return this.socket?.readyState === WebSocket.OPEN;
        }

        isConnecting() {
            return this.socket?.readyState === WebSocket.CONNECTING;
        }

        async ensureConnected() {
            // 切れていたときの退出が裏で続いているあいだは、その片付けを待つ（新しい参加と混ざらないように）
            if (this.leavingOffline) await this.leavingOffline;
            this.isLeaving = false;
            if (this.isOpen()) return;
            if (this.connecting && this.isConnecting()) return this.connecting;
            await this.connect();
        }

        request(message) {
            if (!this.isOpen()) {
                // つなぎ直しを予約してあれば、それに任せる（送るたびに接続して、間隔を伸ばす仕組みが効かなくならないように）
                if (this.session && !this.reconnectTimer) this.reconnect();
                return false;
            }
            if (message.action === 'join') this.joiningRoomCode = message.roomCode;
            this.socket.send(JSON.stringify(message));
            return true;
        }

        // 接続を保つための ping。往復時間から時計のずれも直す
        startPing() {
            this.stopPing();
            this.ping();
            this.pingTimer = setInterval(() => this.ping(), this.pingIntervalMs);
        }

        stopPing() {
            clearInterval(this.pingTimer);
            this.pingTimer = null;
            clearTimeout(this.syncTimer);
            this.syncTimer = null;
            this.clearPongTimer();
            this.stopRejoin();
        }

        // 部屋にいれば、最後に受け取った版を添える（サーバーの部屋のほうが新しければ、今の lobby と state が送り直される）
        ping() {
            const message = { action: 'ping', clientTime: Date.now() };
            if (this.isInRoom() && Number.isFinite(this.lastVersion)) message.version = this.lastVersion;
            if (this.request(message) && this.pongTimeoutMs && !this.pongTimer) {
                this.pongTimer = setTimeout(() => {
                    this.pongTimer = null;
                    this.dropSocket();
                }, this.pongTimeoutMs);
            }
        }

        // lobby・state が届くたびに掛け直す。届かないまま syncIdleMs たったら、版を添えた ping を送る
        // （送信が API Gateway に断られて届かないことがある。相手の番を待つ側は何も送らないので、自分から確かめる）
        scheduleSync() {
            clearTimeout(this.syncTimer);
            this.syncTimer = null;
            if (!this.syncIdleMs) return;
            this.syncTimer = setTimeout(() => {
                if (!this.isOpen() || !this.isInRoom()) return;
                this.ping();
                this.scheduleSync();
            }, this.syncIdleMs);
        }

        // ===== 部屋の操作 =====

        // 部屋はすべて公開（listRooms の一覧に載る）。2つめの引数（{ public }）は、前の版の呼び方のために受け取って無視する
        // 1.12.0 より前のサーバーでも公開になるように、public: true を付けて送る
        async createRoom(name) {
            await this.ensureConnected();
            this.pendingName = name;
            return this.request({ action: 'create', name, public: true });
        }

        // createRoom と同じだが、部屋に入れたら（joined）resolve し、断られたら（返事がなければ）reject する（reject の形は enterRoom と同じ）
        createAndEnter(name, { timeoutMs = JOIN_TIMEOUT_MS } = {}) {
            return this.awaitJoined(() => this.createRoom(name), timeoutMs);
        }

        // 入れる公開の部屋の一覧を取る。[{ roomCode, hostName, players, maxPlayers, settings, createdAt }] で resolve する
        // 入るときは、roomCode を enterRoom・joinRoom に渡す
        // 観戦できるゲームなら、ふだんの一覧の配列に spectatable: true が付く
        // spectate: true なら、観戦できる部屋（対戦中の公開の部屋）の一覧。項目に spectators・maxSpectators が足される。入るときは spectate に渡す
        async listRooms({ timeoutMs = LIST_TIMEOUT_MS, spectate = false } = {}) {
            await this.ensureConnected();
            return new Promise((resolve, reject) => {
                const listError = (message, code) => Object.assign(new Error(message), { code });
                const done = (error, rooms) => {
                    offs.forEach(off => off());
                    clearTimeout(timer);
                    if (error) reject(error); else resolve(rooms);
                };
                const offs = [
                    // 観戦の一覧と、ふだんの一覧を取り違えない
                    this.on('rooms', message => {
                        if (Boolean(message.spectate) !== spectate) return;
                        const rooms = message.rooms ?? [];
                        // 観戦できるゲームの印（配列の中身は変えずに添える。前の版のサーバーは付けない）
                        if (message.spectatable) Object.defineProperty(rooms, 'spectatable', { value: true });
                        done(null, rooms);
                    }),
                    this.on('connection', open => { if (!open) done(listError('サーバーとの接続が切れました', 'disconnected')); })
                ];
                const timer = setTimeout(() => done(listError('サーバーから返事がありません', 'timeout')), timeoutMs);
                if (!this.request({ action: 'listRooms', ...(spectate ? { spectate: true } : {}) })) done(listError('サーバーに接続できませんでした', 'not_connected'));
            });
        }

        // 同じ部屋に入ったことがあれば、その席に戻る（観戦していたなら、観戦者として戻る）
        // spectate: true なら観戦者として入る（対戦中でも入れる。席を持たず、操作は送れない）
        async joinRoom(roomCode, name, { spectate = false } = {}) {
            await this.ensureConnected();
            this.pendingName = name;
            const code = String(roomCode ?? '').trim();
            // 観戦で入るときは、観戦者として保存した token だけを使う（同じ端末の参加者の席を、観戦で取ってしまわないように）
            // 共有の参加情報も、同じ名前の人のものだけ使う（同じ端末の別の人が、他人の席を取ってしまわないように）
            const sameName = (session) => typeof name === 'string' && name !== '' && session?.name === name;
            const sameRoom = this.session?.roomCode === code && sameName(this.session) && (!spectate || this.session.spectator === true);
            // 別のゲームの画面から来たときは、共有の参加情報の token を使う（同じ席に戻る）
            const shared = sameRoom ? null : this.loadSharedSession(code);
            const sharedRoom = shared?.roomCode === code && sameName(shared) && (!spectate || shared.spectator === true);
            const token = sameRoom ? this.session.token : (sharedRoom ? shared.token : undefined);
            return this.request({ action: 'join', roomCode: code, name, token, ...(spectate ? { spectate: true } : {}) });
        }

        // 観戦で入る（enterRoom の spectate: true と同じ）。断られたら（spectate_unavailable・spectators_full など）reject する
        spectate(roomCode, name, options = {}) {
            return this.enterRoom(roomCode, name, { ...options, spectate: true });
        }

        // joinRoom と同じだが、参加できたら（joined）resolve し、断られたら reject する
        // reject の Error には code がある（サーバーのコード、または 'disconnected'・'timeout'・'not_connected'）
        // fromServer はサーバーに断られたとき true。'error' のイベントも、これまでどおり届く
        enterRoom(roomCode, name, { timeoutMs = JOIN_TIMEOUT_MS, spectate = false } = {}) {
            return this.awaitJoined(() => this.joinRoom(roomCode, name, { spectate }), timeoutMs);
        }

        // resume と同じだが、戻れたら resolve し、断られたら（返事がなければ）reject する（reject の形は enterRoom と同じ）
        enterSavedRoom({ timeoutMs = JOIN_TIMEOUT_MS } = {}) {
            return this.awaitJoined(() => this.resume(), timeoutMs);
        }

        // send を呼んで、joined が届くのを待つ
        async awaitJoined(send, timeoutMs) {
            let settle;
            const result = new Promise((resolve, reject) => { settle = { resolve, reject }; });
            result.catch(() => {}); // 呼んだ側が受け取る前に断られても、未処理の reject にしない
            const roomError = (message, code, fromServer = false) => Object.assign(new Error(message), { code, fromServer });
            let settled = false;
            const done = (error, message) => {
                if (settled) return;
                settled = true;
                offs.forEach(off => off());
                clearTimeout(timer);
                if (error) settle.reject(error); else settle.resolve(message);
            };
            // 一度もつながらなかった切断は 'disconnected' ではなく 'not_connected' とする
            // （接続に失敗すると close の通知が先に届くことがあり、そのままだと言い分けが逆になる）
            let opened = this.isOpen();
            const offs = [
                this.on('joined', message => done(null, message)),
                this.on('error', message => done(roomError(message.message, message.code, true))),
                this.on('connection', open => {
                    if (open) { opened = true; return; }
                    if (opened) done(roomError('サーバーとの接続が切れました', 'disconnected'));
                    else done(roomError('サーバーに接続できませんでした', 'not_connected'));
                })
            ];
            const timer = setTimeout(() => done(roomError('サーバーから返事がありません', 'timeout')), timeoutMs);
            try {
                if (!await send()) done(roomError('サーバーに接続できませんでした', 'not_connected'));
            } catch (error) {
                done(Object.assign(error, { code: 'not_connected', fromServer: false }));
            }
            return result;
        }

        // 招待URL（?room=部屋番号）で開いていれば、その部屋に入る。招待URLでなければ null を返す
        // サーバーに断られたら（部屋がない・満員など）、URL から部屋番号を外してから reject する（再読み込みで、また参加しようとしないように）
        async joinFromInvite(name, options) {
            const roomCode = NetplayClient.inviteRoomCode(this.roomParam);
            if (!roomCode) return null;
            try {
                return await this.enterRoom(roomCode, name, options);
            } catch (error) {
                if (error.fromServer) this.setRoomUrl(null);
                throw error;
            }
        }

        // 保存した参加情報で、前の席に戻る
        async resume() {
            if (!this.session) return false;
            this.autoRejoin = true;
            await this.ensureConnected();
            return this.request({ action: 'join', roomCode: this.session.roomCode, token: this.session.token });
        }

        // 部屋を出る（サーバーの返事を少し待って、接続を閉じる。参加情報と、URL の部屋番号も消す）
        // 接続が切れていて参加情報があるときは、つなぎ直して token で参加し直してから退出を送る
        // （届くまで参加情報は消さない。つなぎ直しが続けて失敗したら、これまでどおり消して閉じる）
        leave() {
            if (!this.isOpen() && this.session && !this.leavingOffline) {
                this.leavingOffline = this.leaveOffline().finally(() => { this.leavingOffline = null; });
                return;
            }
            const sent = this.request({ action: 'leave' });
            this.isLeaving = true;
            const roomCode = this.session?.roomCode;
            this.clearSession();
            this.setRoomUrl(null, roomCode);
            if (!sent) {
                this.close();
                return;
            }
            this.leaveTimer = setTimeout(() => this.close(), LEAVE_TIMEOUT_MS);
        }

        async leaveOffline() {
            const session = this.session;
            this.isLeaving = true; // 自動のつなぎ直し（reconnect）を止める。ここで自分でつなぐ
            this.clearReconnectTimer();
            this.setRoomUrl(null, session.roomCode);
            // 届くまで参加情報は残すが、退出の途中の印を付ける（開き直した画面が、この部屋に戻らないように）
            const stored = this.storedSession();
            if (this.isSameSeat(stored, session)) this.saveSession({ ...stored, leaving: true });
            for (let attempt = 0; attempt < LEAVE_ATTEMPTS; attempt++) {
                if (attempt > 0) await new Promise(resolve => setTimeout(resolve, this.reconnectDelayMs));
                if (await this.tryLeaveOffline(session) !== 'failed') break;
            }
            this.offlineLeaveHandler = null;
            this.clearSession();
            this.close();
        }

        // つなぐ → token で join → leave → left を待つ。'left'（退出できた）/ 'rejected'（サーバーが席を知らない。もう退出済み）/ 'failed'（届かなかった）
        tryLeaveOffline(session) {
            return new Promise(resolve => {
                let off = () => {};
                const done = (result) => {
                    clearTimeout(timer);
                    off();
                    this.offlineLeaveHandler = null;
                    resolve(result);
                };
                const timer = setTimeout(() => done('failed'), LEAVE_ATTEMPT_TIMEOUT_MS);
                // このあいだに届くメッセージは、画面には知らせず、退出の手続きだけに使う
                this.offlineLeaveHandler = (message) => {
                    if (message.type === 'joined') this.socket?.send(JSON.stringify({ action: 'leave' }));
                    else if (message.type === 'left') done('left');
                    else if (message.type === 'error') done(['busy', 'internal'].includes(message.code) ? 'failed' : 'rejected');
                };
                off = this.on('connection', open => { if (!open) done('failed'); });
                const opened = this.isOpen() ? Promise.resolve()
                    : (this.connecting && this.isConnecting() ? this.connecting : this.connect());
                opened
                    .then(() => this.socket.send(JSON.stringify({ action: 'join', roomCode: session.roomCode, token: session.token })))
                    .catch(() => done('failed'));
            });
        }

        close() {
            clearTimeout(this.leaveTimer);
            this.clearReconnectTimer();
            this.stopPing();
            this.clearStates();
            const socket = this.socket;
            this.socket = null;
            socket?.close();
            this.lobby = null;
            this.seat = null;
            this.matchId = null;
            this.awaitingRejoin = false;
            this.releaseAwake();
        }

        // 対戦中は、相手を待つ間に画面が消えて接続が切れないようにする（Screen Wake Lock。使えない端末では何もしない）
        // lobby・state が届くたびに呼ぶ。対戦中でなくなった・しばらく何も届かないときは放す
        keepAwake() {
            if (this.lobby?.status !== 'playing' || this.isLeaving || this.disposed) {
                this.releaseAwake();
                return;
            }
            if (typeof navigator === 'undefined' || !navigator.wakeLock || document.visibilityState !== 'visible') return;
            clearTimeout(this.awakeTimer);
            this.awakeTimer = setTimeout(() => this.releaseAwake(), AWAKE_IDLE_MS);
            if (this.wakeLock || this.wakeLockPending) return;
            this.wakeLockPending = true;
            navigator.wakeLock.request('screen').then(lock => {
                this.wakeLockPending = false;
                if (!this.awakeTimer) { // 待っている間に、対戦が終わった・部屋を出た
                    lock.release().catch(() => {});
                    return;
                }
                this.wakeLock = lock;
                lock.addEventListener('release', () => { if (this.wakeLock === lock) this.wakeLock = null; });
            }).catch(() => { this.wakeLockPending = false; }); // 電池の節約中などは断られる
        }

        releaseAwake() {
            clearTimeout(this.awakeTimer);
            this.awakeTimer = null;
            const lock = this.wakeLock;
            this.wakeLock = null;
            lock?.release().catch(() => {});
        }

        // ゲームの操作を送る。対戦中の操作には今の matchId を付ける（前の対戦の操作が混ざらないように）
        send(action, payload = {}) {
            return this.request({ matchId: this.matchId ?? undefined, ...payload, action });
        }

        start() { return this.request({ action: 'start' }); }
        ready(ready = true) { return this.request({ action: 'ready', ready }); }
        backToLobby() { return this.request({ action: 'backToLobby' }); }
        setSettings(settings) { return this.request({ action: 'setSettings', settings }); }
        setGame(game) { return this.request({ action: 'setGame', game }); }
        addCpu() { return this.request({ action: 'addCpu' }); }
        removeCpu(seat) { return this.request({ action: 'removeCpu', seat }); }
        stamp(stamp) { return this.request({ action: 'stamp', stamp }); }
        // 切断したまま戻らない席を CPU に替える（lobby.takeoverable に入っている席だけ。部屋にいる誰でも送れる）
        takeoverSeat(seat) { return this.request({ action: 'takeoverSeat', seat }); }

        isInRoom() {
            return this.lobby !== null;
        }

        isHost() {
            return this.lobby !== null && this.seat !== null && this.lobby.hostSeat === this.seat;
        }

        // 観戦者として部屋にいるか（観戦者の lobby には spectator: true が付く）
        isSpectator() {
            return this.lobby ? this.lobby.spectator === true : Boolean(this.session?.spectator);
        }

        // サーバーの今の時刻（開始時刻などを端末の時計に直すときに使う）
        serverNow() {
            return Date.now() + this.clockOffset;
        }

        // サーバーの時刻を、端末の時刻に直す
        toLocalTime(serverTime) {
            return serverTime - this.clockOffset;
        }

        // ===== サーバーからのメッセージ =====

        receive(message) {
            this.updateClock(message);
            if (this.offlineLeaveHandler) {
                this.offlineLeaveHandler(message);
                return;
            }
            // 操作ごとに別の Lambda が送るので、届く順は入れ替わりうる。前に受け取ったものより古い版の lobby・state は捨てる
            if (this.isStale(message)) {
                // 盤面は捨てるが、その版で増えた logs・events（history に挙がった配列）は取り込めるように知らせる
                if (message.type === 'state' && message.history?.length) this.emit('staleState', message);
                return;
            }
            this.checkProtocol(message);
            if (['lobby', 'state'].includes(message.type)) this.scheduleSync();
            switch (message.type) {
                case 'joined':
                    this.stopRejoin();
                    this.rejoinFailures = 0;
                    this.autoRejoin = true;
                    this.awaitingRejoin = false;
                    this.lastVersion = -Infinity;
                    this.seat = message.seat;
                    this.session = { roomCode: message.roomCode, token: message.token, seat: message.seat, name: this.pendingName ?? this.session?.name };
                    if (message.spectator) this.session.spectator = true;
                    this.saveSession(this.session);
                    this.saveSharedSession(this.session);
                    break;
                case 'lobby':
                    // まだ見せていない state（CPU の手）があれば、その後ろに並べる（state より先に「対戦後」を知らせないため）
                    if (message.status !== 'lobby' && (this.stateTimer || this.stateQueue.length > 0)) {
                        this.stateQueue.push(message);
                        return;
                    }
                    this.applyLobby(message);
                    break;
                case 'state':
                    if (message.matchId !== undefined && this.matchId !== null && message.matchId < this.matchId) return;
                    this.keepAwake();
                    this.enqueueState(message);
                    this.emit('message', message);
                    return;
                case 'left':
                    this.emit('left', message);
                    this.emit('message', message);
                    this.close();
                    return;
                case 'error':
                    if (this.rejoining) {
                        // 混み合っているだけなら、知らせずに送り直す
                        if (RETRYABLE_CODES.includes(message.code)) {
                            this.retryRejoin();
                            return;
                        }
                        this.stopRejoin();
                        // 切れている間に部屋がなくなった：戻れないので、参加情報を消して 'roomLost' を知らせる
                        if (['room_not_found', 'not_member', 'removed'].includes(message.code)) {
                            this.abandonRoom(message, 'roomLost', { keepShared: message.code === 'room_not_found' });
                            return;
                        }
                    }
                    // 切断している間に席を CPU に替えられた（token の席が退出済み）。戻れないので、参加情報を消し、つなぎ直しをやめて 'seatTaken' を知らせる
                    if (message.code === 'seat_taken' && this.session?.roomCode === this.joiningRoomCode) {
                        this.abandonRoom(message, 'seatTaken');
                        return;
                    }
                    // 保存した部屋に戻れなかったら（部屋が消えた・退出済み）、参加情報を消して再接続しない
                    if (!this.lobby && this.session?.roomCode === this.joiningRoomCode
                        && ['room_not_found', 'not_member', 'already_started', 'removed'].includes(message.code)) {
                        // 部屋が別のゲームに変わったときもこの断りになるので、共有の参加情報は残す（そのゲームのページから戻れる）
                        this.clearSession({ keepShared: message.code === 'room_not_found' });
                    }
                    break;
            }
            this.emit(message.type, message);
            this.emit('message', message);
        }

        // サーバーが、この画面より新しい通信の形を知らせてきたら、1回だけ 'outdated' を出す
        // 番号は形が変わったときだけ上げる（番号がない・小さいサーバーでは何もしない）。部屋は出ず、接続もそのまま
        checkProtocol(message) {
            if (this.outdated || !['lobby', 'state'].includes(message.type)) return;
            // 部屋が別のゲームに変わったときの番号は、比べない（そのゲームのページへ移る）
            const game = message.type === 'lobby' ? message.game : this.lobby?.game;
            const otherGame = Boolean(this.game && game && game !== this.game);
            if (!(message.protocol > NetplayClient.PROTOCOL || (!otherGame && message.gameProtocol > this.protocol))) return;
            this.outdated = true;
            this.emit('outdated');
        }

        // 戻れない部屋の後始末（参加情報と URL の部屋番号を消し、つなぎ直しをやめて、理由を知らせて閉じる）
        abandonRoom(message, event, { keepShared = false } = {}) {
            this.isLeaving = true;
            const roomCode = this.session?.roomCode;
            this.clearSession({ keepShared });
            this.setRoomUrl(null, roomCode);
            this.emit('error', message);
            this.emit('message', message);
            this.emit(event, message);
            this.close();
        }

        // 部屋の版（version）が、前に受け取った lobby・state より小さければ古い。同じ版（CPU の手など、1回の保存で送ったもの）は捨てない
        isStale(message) {
            if (!['lobby', 'state'].includes(message.type) || typeof message.version !== 'number') return false;
            if (message.version < this.lastVersion) return true;
            this.lastVersion = message.version;
            return false;
        }

        applyLobby(message) {
            // 部屋のゲームが、この画面のゲームと違う（ホストが変えた）。画面の側で、別のゲームのページへ移る
            const changed = Boolean(this.game) && typeof message.game === 'string' && message.game !== this.game;
            this.lobby = message;
            this.touchSession();
            this.seat = message.seat;
            this.matchId = message.matchId;
            this.keepAwake();
            if (this.session && this.session.seat !== message.seat) {
                this.session.seat = message.seat;
                this.saveSession(this.session);
            }
            // ロビーに戻ったら、まだ見せていない前の対戦のビューを捨てる
            if (message.status === 'lobby') this.clearStates();
            if (changed) this.emit('gameChanged', { game: message.game, roomCode: message.roomCode });
        }

        // ping の返事は往復時間の半分を引いて、一番速かったときの値を使う。それ以外は ping が届くまでの仮の値
        updateClock(message) {
            if (!Number.isFinite(message.serverNow)) return;
            const now = Date.now();
            if (message.type === 'pong' && Number.isFinite(message.clientTime)) {
                const roundTrip = now - message.clientTime;
                if (roundTrip <= this.bestRoundTrip) {
                    this.bestRoundTrip = roundTrip;
                    this.clockOffset = message.serverNow - (message.clientTime + roundTrip / 2);
                }
                return;
            }
            if (this.bestRoundTrip === Infinity) this.clockOffset = message.serverNow - now;
        }

        // CPU の手（cpu: true）は間を置いて1手ずつ届ける（そのあいだに届いた lobby も、順番を守って届ける）
        enqueueState(message) {
            if (!this.cpuStepDelayMs) {
                this.emit('state', message);
                return;
            }
            this.stateQueue.push(message);
            this.playStates();
        }

        // 前の state を見せてから cpuStepDelayMs たつまで、次の CPU の手を待たせる（1通ずつ別々に届いても間を置く）
        playStates() {
            if (this.stateTimer || this.stateQueue.length === 0) return;
            const next = this.stateQueue[0];
            const wait = next.cpu ? this.lastStateAt + this.stepDelay(next) - Date.now() : 0;
            if (wait > 0) {
                this.stateTimer = setTimeout(() => {
                    this.stateTimer = null;
                    this.playStates();
                }, wait);
                return;
            }
            this.stateQueue.shift();
            if (next.type === 'lobby') {
                this.applyLobby(next);
                this.emit('lobby', next);
                this.emit('message', next);
            } else {
                this.lastStateAt = Date.now();
                this.lastState = next;
                this.emit('state', next);
            }
            this.playStates();
        }

        // 関数なら、同じ手には同じ値を使う（待つあいだにタイマーで求め直しても、乱数の値が変わらないように）
        stepDelay(next) {
            if (typeof this.cpuStepDelayMs !== 'function') return this.cpuStepDelayMs;
            if (this.nextDelay?.message !== next) {
                this.nextDelay = { message: next, ms: Number(this.cpuStepDelayMs(next, this.lastState)) || 0 };
            }
            return this.nextDelay.ms;
        }

        clearStates() {
            clearTimeout(this.stateTimer);
            this.stateTimer = null;
            this.stateQueue = [];
            this.lastState = null;
            this.nextDelay = null;
        }

        // ===== 招待URL =====

        // 招待URL（?room=部屋番号）。接続先の ?server= は残す（手元で別のポートのサーバーを試すときも、同じサーバーにつながるように）
        inviteUrl(roomCode = this.lobby?.roomCode ?? this.session?.roomCode) {
            const current = new URL(location.href);
            const url = new URL(location.href);
            url.search = '';
            url.hash = '';
            this.keepParams.forEach(name => {
                const value = current.searchParams.get(name);
                if (value !== null) url.searchParams.set(name, value);
            });
            url.searchParams.set(this.roomParam, roomCode);
            return url.toString();
        }

        // 開いた URL の部屋番号（招待URLから開いたとき）
        static roomCodeFromUrl(roomParam = 'room') {
            if (typeof location === 'undefined') return null;
            return new URLSearchParams(location.search).get(roomParam);
        }

        // 招待URLで開いたときの部屋番号。部屋番号の形（数字4桁）でなければ null
        static inviteRoomCode(roomParam = 'room') {
            const roomCode = NetplayClient.roomCodeFromUrl(roomParam)?.trim();
            return NetplayClient.isRoomCode(roomCode) ? roomCode : null;
        }

        // 今の URL に部屋番号を入れる（再読み込みしても部屋に戻れる）。null で外す
        // only: 外すときに、URL の部屋番号がこれと違えば残す（出る部屋とは別の部屋の招待は消さない）
        setRoomUrl(roomCode, only) {
            if (typeof location === 'undefined' || typeof history === 'undefined') return;
            const url = new URL(location.href);
            if (!roomCode && !url.searchParams.has(this.roomParam)) return;
            if (!roomCode && only && url.searchParams.get(this.roomParam) !== only) return;
            if (roomCode) {
                url.searchParams.set(this.roomParam, roomCode);
            } else {
                url.searchParams.delete(this.roomParam);
            }
            history.replaceState(history.state, '', url);
        }

        // ===== 参加情報の保存 =====

        // 保存した時刻（savedAt）が期限より前のものは、使わずに消す。時刻のない（古い版が保存した）ものは、そのまま使う
        isExpiredSession(session) {
            return typeof session?.savedAt === 'number' && Date.now() - session.savedAt > SESSION_MAX_AGE_MS;
        }

        loadSession() {
            try {
                const session = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
                if (this.isExpiredSession(session)) {
                    localStorage.removeItem(this.storageKey);
                    return null;
                }
                this.sessionSavedAt = session?.savedAt ?? 0;
                return session;
            } catch {
                return null;
            }
        }

        // 部屋の状態が届くたびに呼ぶ。保存してから時間が経っていれば、保存した時刻だけを新しくする
        touchSession() {
            if (this.session && Date.now() - (this.sessionSavedAt ?? 0) > SESSION_TOUCH_MS) {
                this.saveSession(this.session);
                this.saveSharedSession(this.session);
            }
        }

        saveSession(session) {
            try {
                if (session) {
                    this.sessionSavedAt = Date.now();
                    localStorage.setItem(this.storageKey, JSON.stringify({ ...session, savedAt: this.sessionSavedAt }));
                } else {
                    localStorage.removeItem(this.storageKey);
                }
            } catch {
                // 保存できなくても、このページを開いている間は遊べる
            }
        }

        // keepShared: 全ゲーム共有の参加情報は残す（部屋が別のゲームに変わったときは、そのゲームのページから戻るのに使う）
        // 保存を消すのは、自分のもの（部屋番号と token が同じ）だけ。切断中の退出が終わる前に、同じキーへ
        // 次の部屋の参加情報が保存されていることがある（閉じて開き直したときは、別の NetplayClient が保存する）
        clearSession({ keepShared = false } = {}) {
            const mine = this.session;
            this.session = null;
            if (!mine) return;
            if (this.isSameSeat(this.storedSession(), mine)) this.saveSession(null);
            // 共有の参加情報も、自分の席のものなら消す（ほかの部屋・ほかの人のものは残す）
            if (!keepShared && this.isSameSeat(this.loadSharedSession(mine.roomCode), mine)) this.saveSharedSession(null, mine.roomCode);
        }

        isSameSeat(a, b) {
            return Boolean(a) && a.roomCode === b.roomCode && a.token === b.token;
        }

        // このゲームのキーに、いま保存されている参加情報（this.session とは違うことがある）
        storedSession() {
            try {
                return JSON.parse(localStorage.getItem(this.storageKey) || 'null');
            } catch {
                return null;
            }
        }

        // 全ゲームで共有する参加情報（部屋番号ごと。{ roomCode, token, seat, name, spectator, game }）。読めなければ null
        loadSharedSession(roomCode) {
            try {
                const session = JSON.parse(localStorage.getItem(`${SHARED_SESSION_KEY_PREFIX}${roomCode}`) || 'null');
                if (this.isExpiredSession(session)) {
                    localStorage.removeItem(`${SHARED_SESSION_KEY_PREFIX}${roomCode}`);
                    return null;
                }
                return session && typeof session.roomCode === 'string' && typeof session.token === 'string' ? session : null;
            } catch {
                return null;
            }
        }

        saveSharedSession(session, roomCode = session?.roomCode) {
            try {
                if (session && roomCode) {
                    localStorage.setItem(`${SHARED_SESSION_KEY_PREFIX}${roomCode}`,
                        JSON.stringify({ ...session, game: this.game || session.game || undefined, savedAt: Date.now() }));
                } else if (roomCode) {
                    localStorage.removeItem(`${SHARED_SESSION_KEY_PREFIX}${roomCode}`);
                }
            } catch {
                // 保存できなくても、このページを開いている間は遊べる
            }
        }
    }

    NetplayClient.PROTOCOL = 1; // netplay-kit の通信の形の番号。前の版の画面では続けられない変更のときだけ上げる（server/room-service.js の PROTOCOL と同じにする）
    NetplayClient.ROOM_CODE_LENGTH = 4; // 部屋番号の桁数（入力欄の maxlength や説明の文に使う）
    globalThis.NetplayClient = NetplayClient;
})();
