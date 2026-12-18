/**
 * オンライン対戦のゲーム固有の部分：スタンプと、リアルタイムモードの初期配置の ping
 * 入口・ロビー・接続は共通部品の NetplayLobby が行う。ここは、対戦中のコントローラー（NetplayLobby が onStart で渡す）に足すだけ
 */

export const CPU_STEP_DELAY_MS = 700;          // CPUの手はローカル対戦と同じ間隔で順に見せる
export const REALTIME_CPU_STEP_DELAY_MS = 350; // リアルタイムモードでは、CPU が並んで動くので間を短くする
// リアルタイムモードの初期配置で CPU が置いている間、サーバーに時刻を確かめさせる間隔
// （サーバーはタイマーを持てないので、届いたメッセージのたびに、置く時刻が来た CPU に置かせる）
const SETUP_PING_INTERVAL_MS = 1000;

const attached = new WeakSet();

// 対戦のコントローラーに、スタンプの受信と初期配置の ping を足す（同じコントローラーには1回だけ）
export function attachOnlineExtras(controller, { onStamp }) {
    if (attached.has(controller)) return;
    attached.add(controller);
    let timer = null;
    const stop = () => {
        clearInterval(timer);
        timer = null;
    };
    // リアルタイムモードの初期配置で、CPU（代行を含む）がまだ置いている間だけ ping を送り続ける
    const update = () => {
        const view = controller.view;
        const waiting = controller.lobby?.status === 'playing' && controller.net.isInRoom()
            && Boolean(view?.realtimeSetup && view.setup.placing.some(seat => view.players[seat].isCPU || view.players[seat].proxy));
        if (!waiting) return stop();
        timer ??= setInterval(() => (controller.net.isInRoom() ? controller.net.ping() : stop()), SETUP_PING_INTERVAL_MS);
    };
    controller.on('update', update);
    controller.net.on('lobby', update);
    controller.net.on('stamp', onStamp);
}

// CPU の手を見せる間（リアルタイムモードかどうかで変える）
export const cpuStepDelayFor = (settings) => (settings?.mode === 'realtime' ? REALTIME_CPU_STEP_DELAY_MS : CPU_STEP_DELAY_MS);
