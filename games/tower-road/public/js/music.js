// 音（BGM と遊びの中の音は sound/bgm.js、共通の効果音は sound/effects.js、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリックのあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.createPlayer({ library: 'tower-road', storageKey: 'tower-road.sound' });
music.setup();

let current = null;
export function playSong(name) {
    if (name === current) return;
    current = name;
    music.playBgm(name);
}
playSong('plan');

Sound.bindToggle(music);
