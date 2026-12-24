// 音（BGM は sound/bgm.js、効果音は共通の sound/effects.js）
// 最初のタップ・クリックのあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.createPlayer({ library: 'hedgehog-road', storageKey: 'hedgehog-road.sound' });
music.setup();
music.playBgm('stroll');

Sound.bindToggle(music);
