// BGM は sound/bgm.js、効果音は共通の sound/effects.js。最初の操作のあとに鳴り始め、.sound-toggle でまとめて ON/OFF する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.setupGameMusic({ library: 'secret-mission', storageKey: 'secret-mission.sound', bgm: 'shadow' });
