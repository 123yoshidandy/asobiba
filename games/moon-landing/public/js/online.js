/**
 * オンライン（同じ盤で結果を競う）の画面のつなぎ
 * 入口とロビーは netplay-kit の NetplayLobby、同時プレイの進め方・残り時間の帯・結果の窓は solo-race-kit の写し（js/solo-race/）
 * 配られた回は ui.beginOnline で出し、進んだら session.changed() を呼ぶ（race-ui.js）
 */

import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { SoloRaceSession, RaceHud, showRaceResult } from './solo-race/solo-race-screen.js';
import { CPU_LEVELS } from './solo-race/solo-race.js';
import adapter, { raceSettingsOptions, formatMeasure } from './race-adapter.js';

export function setupOnline(ui) {
    const serverUrl = getServerUrl();
    const button = document.getElementById('online');
    button.hidden = !serverUrl;

    const hud = new RaceHud(document.getElementById('race-hud'), { format: formatMeasure });

    const session = new SoloRaceSession({
        adapter,
        storageKey: 'moon-landing.race',
        onBegin: (game) => ui.beginOnline(game, session),
        onTick: (info) => hud.render(info),
        onEnd: (view) => {
            ui.closeDialogs();
            showRaceResult({
                view,
                format: formatMeasure,
                title: view.ranking?.find(r => r.seat === view.seat)?.rank === 1 ? '1位です！' : '結果',
                onAgain: () => lobby.rematch(),
                onHome: () => lobby.leave()
            });
        }
    });

    const lobby = new NetplayLobby({
        title: '月への着陸',
        game: 'moon-landing',
        serverUrl,
        allowCpu: true,
        minPlayers: 2,
        maxPlayers: 4,
        settings: [
            ...raceSettingsOptions,
            { key: 'cpuLevel', label: 'CPU の強さ', options: CPU_LEVELS.map(level => ({ value: level.id, label: level.label })) }
        ],
        onStart: (controller) => session.attach(controller),
        onUpdate: () => session.update(),
        onError: (message) => ui.toast(message),
        onExit: () => {
            session.stop();
            hud.show(false);
            ui.endOnline();
        }
    });

    button.addEventListener('click', () => lobby.open());
    ui.onlineLeave = () => lobby.confirmLeave();
    // 裏で始まった対戦は、画面に戻ったときに動かし始める
    document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.race) ui.startLoop(); });
    lobby.boot();
    return lobby;
}
