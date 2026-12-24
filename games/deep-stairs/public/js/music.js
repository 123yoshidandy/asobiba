// 音（BGM は sound/bgm.js、効果音は共通の sound/effects.js、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリックのあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.createPlayer({ library: 'deep-stairs', storageKey: 'deep-stairs.sound' });
music.setup();

let current = null;
export function playSong(name) {
    if (name === current) return;
    current = name;
    music.playBgm(name);
}
playSong('cave');

Sound.bindToggle(music);
