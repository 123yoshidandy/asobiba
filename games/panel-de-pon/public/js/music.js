// 音（BGM と遊びの中の効果音は sound/bgm.js、勝ち負けは共通の効果音の sound/effects.js、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリック・キー入力のあとに鳴らせるようになり、別のタブを見ている間は止める
// ON/OFF はゲームの設定（settings.js の sound と bgm。タイトル画面とプレイ中の「サウンド」）が持ち、保存もそちらでする
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

const music = Sound.createPlayer({ library: 'panel-de-pon' });
music.setup();

// 音を使えるようにする。ブラウザの制限により、クリックやキー入力の処理中に呼ぶ
export function initSound() {
    music.unlock();
}

// ゲームの設定の ON/OFF をプレイヤーに伝える（流している途中で切り替えたときは、その場で止める・流し直す）
export function setSoundSettings({ effects, bgm }) {
    music.setSettings({ effects, bgm });
}

// 試合の BGM を頭から流す（BGM が OFF なら、ON にしたときに流れる）
export function startBgm() {
    music.playBgm('popparade');
}

export function stopBgm() {
    music.stopBgm();
}

// 試合の結果の音（'WIN'・'LOSE'。引き分けや中止は知らせの音）
export function playResult(title) {
    if (title === 'WIN') music.play('win');
    else if (title === 'LOSE') music.play('lose');
    else music.play('notify');
}

// ゲームの出来事に応じて効果音を鳴らす。消える順・連鎖の数で、高さ違いの音を選ぶ（sound/bgm.js）
export function playEventSounds(events) {
    for (const event of events) {
        switch (event.type) {
            case 'pop':
                music.play(`pop${Math.min(event.index, 12)}`);
                break;
            case 'chain':
                music.play(`chain${Math.min(Math.max(event.value, 2), 10)}`);
                break;
            case 'swap':
            case 'combo':
            case 'land':
                music.play(event.type);
                break;
            default:
                // attack などは音を鳴らさない
        }
    }
}
