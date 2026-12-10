// 音（BGM は sound/bgm.js、効果音は共通の sound/effects.js と bgm.js の遊びの中の音、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリック・キー入力のあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.createPlayer({ library: 'snake', storageKey: 'snake.sound' });
music.setup();

// ヘビが速くなるほど、同じ曲の速いほうへ切り替える（calm → brisk → rush）。interval は進む間隔（フレーム。小さいほど速い）
export const songForInterval = (interval) => (interval <= 6 ? 'rush' : interval <= 8.5 ? 'brisk' : 'calm');
let current = null;
export function playSong(name) {
    if (name === current) return;
    current = name;
    music.playBgm(name);
}
playSong('calm');

// ボタンの表示（aria-pressed）を ON/OFF に合わせる
function syncButtons(settings = music.getSettings()) {
    const on = settings.bgm || settings.effects;
    document.querySelectorAll('.sound-toggle').forEach(button => {
        if (button.getAttribute('aria-pressed') !== String(on)) button.setAttribute('aria-pressed', String(on));
    });
}

document.addEventListener('click', event => {
    if (event.target.closest('.sound-toggle')) music.toggleAll();
});
music.onChange(syncButtons);
syncButtons();
