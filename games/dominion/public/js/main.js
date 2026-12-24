/**
 * ドミニオンのメインJavaScriptファイル
 * アプリケーションの起動と初期化を行います
 */

import GameController from './game-controller.js';
import UIController from './ui-controller.js';
import { loadCardArt } from './card-art.js';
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
document.addEventListener('DOMContentLoaded', async () => {
    // ゲームコントローラーを初期化
    const gameController = new GameController();
    
    // UIコントローラーを初期化
    const uiController = new UIController(gameController);

    // 動作確認用（ヘッドレス Chrome から状態を見る。online は共通のオンライン画面）
    window.__app = { gameController, uiController, online: uiController.online };
    
    // タイトル画面を出してから、招待のURL（?room=部屋コード）か前回入っていた部屋があれば、その部屋に入る（共通の NetplayLobby）
    uiController.showGameSetup();
    loadCardArt(); // 拡張の絵は、タイトルを出してから読む（待たない）
    await uiController.online.boot();
});

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();