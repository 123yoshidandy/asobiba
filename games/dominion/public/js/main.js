/**
 * ドミニオンのメインJavaScriptファイル
 * アプリケーションの起動と初期化を行います
 */

import GameController from './game-controller.js';
import UIController from './ui-controller.js';
import NetplayClient from './netplay/netplay-client.mjs';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 長押し・右クリックでブラウザのメニューを出さない（入力欄では貼り付けなどに使うので出す）
// カードの右クリックで説明を出す処理（press-handler.js）は、カードの要素で先に動く
document.addEventListener('contextmenu', (event) => {
    if (!event.target.closest('input, textarea')) {
        event.preventDefault();
    }
});

// 画面を拡大させない（ふつうは styles.css の touch-action で止まる。iOS は2本指の操作をここで止める）
// touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
preventZoom();

// DOMの読み込みが完了したら実行
document.addEventListener('DOMContentLoaded', () => {
    // ゲームコントローラーを初期化
    const gameController = new GameController();
    
    // UIコントローラーを初期化
    const uiController = new UIController(gameController);

    // 動作確認用（ヘッドレス Chrome から状態を見る）
    window.__app = { gameController, uiController };
    
    // 招待のURL（?room=部屋コード）で開いたら、オンライン対戦の参加画面を出す（部屋番号は画面に出さない）
    const roomCode = NetplayClient.inviteRoomCode();
    if (roomCode) {
        uiController.showOnlineMenu({ invitedRoom: roomCode });
    } else {
        uiController.showGameSetup();
    }
});

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();