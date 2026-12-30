/* Sueca Nuggers — Música e efeitos chiptune sintetizados em tempo real (Web Audio, 0 ficheiros de som).
 * As três músicas são originais e estão escritas como notas MIDI em TRACKS. */
(function (global) {
  "use strict";

  const prefs = global.SuecaLook.prefs;

  let ctx = null;
  let master = null;
  let musicBus = null;
  let musicFilter = null;
  let musicMood = null;
  let sfxBus = null;
  let tensionBus = null; // sons de suspense: podem ser cortados a meio com "Saltar"
  let noiseBuf = null;
  let muted = false;
  let unlocked = false; // os browsers só deixam tocar som depois de um toque ou clique

  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  function setup() {
    if (ctx) return true;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(limiter);
    sfxBus = ctx.createGain();
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicMood = ctx.createGain();
    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = "lowpass";
    musicFilter.frequency.value = 5200;
    musicFilter.connect(musicMood);
    musicMood.connect(musicBus);
    musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    syncVolumes();
    return true;
  }

  function syncVolumes() {
    if (!ctx) return;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(muted ? 0 : 1, t, 0.02);
    sfxBus.gain.setTargetAtTime(prefs.sfx, t, 0.02);
    musicBus.gain.setTargetAtTime(document.hidden ? 0 : prefs.music * 0.6, t, 0.08);
  }

  // --- Blocos de som -------------------------------------------------------

  function tone(bus, at, freq, dur, type, vol, endFreq) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(bus);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  function noise(bus, at, dur, vol, type, freq, endFreq) {
    const src = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = noiseBuf;
    src.loop = true;
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, at + dur);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f);
    f.connect(g);
    g.connect(bus);
    src.start(at, Math.random() * 0.5);
    src.stop(at + dur + 0.02);
  }

  // --- Efeitos -------------------------------------------------------------

  /** Cria um efeito: só toca se houver som, e recebe atalhos com tempo relativo. */
  function effect(fn, isTension) {
    return (...args) => {
      if (muted || prefs.sfx === 0 || !unlocked || !setup()) return;
      if (ctx.state !== "running") ctx.resume().catch(() => {});
      const now = ctx.currentTime + 0.005;
      if (isTension && !tensionBus) {
        tensionBus = ctx.createGain();
        tensionBus.connect(sfxBus);
      }
      const bus = isTension ? tensionBus : sfxBus;
      const n = (delay, freq, dur, type, vol, end) => tone(bus, now + delay, freq, dur, type, vol, end);
      const z = (delay, dur, vol, type, freq, end) => noise(bus, now + delay, dur, vol, type, freq, end);
      try { fn(n, z, ...args); } catch (_) {}
    };
  }

  const sfx = {
    click: effect((n) => n(0, 520, 0.05, "square", 0.05, 760)),
    select: effect((n, z, on) => {
      n(0, on ? 440 : 660, 0.07, "square", 0.07, on ? 880 : 330);
      z(0, 0.04, 0.1, "highpass", 3000);
    }),
    card: effect((n, z) => {
      const p = 0.92 + Math.random() * 0.16;
      z(0, 0.09, 0.3, "bandpass", 2600 * p, 900);
      n(0.05, 210 * p, 0.08, "triangle", 0.28, 90);
    }),
    deal: effect((n, z) => {
      for (let i = 0; i < 10; i++) {
        z(i * 0.06, 0.05, 0.2, "bandpass", 2000 + i * 180, 1000);
        n(i * 0.06, 260 + i * 26, 0.04, "square", 0.025);
      }
    }),
    bid: effect((n, z, tier) => {
      const base = 60 + Math.min(8, tier || 1) * 2; // apostas mais altas soam mais agudas
      n(0, hz(base), 0.09, "square", 0.09);
      n(0.07, hz(base + 7), 0.16, "square", 0.09);
      z(0.07, 0.05, 0.1, "highpass", 5000);
    }),
    pass: effect((n) => n(0, 220, 0.14, "triangle", 0.16, 130)),
    trump: effect((n, z) => {
      z(0, 0.16, 0.35, "lowpass", 900, 120);
      [0, 4, 7, 12].forEach((s, i) => n(0.05 + i * 0.06, hz(62 + s), 0.2, "square", 0.08));
    }),
    myTurn: effect((n) => {
      n(0, hz(76), 0.08, "square", 0.08);
      n(0.085, hz(81), 0.09, "square", 0.08);
      n(0.17, hz(88), 0.16, "square", 0.075);
      if (prefs.turnVibrate && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        try { navigator.vibrate([45, 35, 55]); } catch (_) {}
      }
    }),
    airhorn: effect((n, z) => {
      // Airhorn de estádio estilo meme (da-da-da-DAAA!) para Bullseye!
      const blast = (at, dur) => {
        [65, 69, 72, 77].forEach((m, idx) => {
          const detune = (idx % 2 ? 1.006 : 0.994);
          n(at, hz(m) * detune, dur, "sawtooth", 0.11, hz(m) * detune * 1.01);
        });
        z(at, Math.min(0.06, dur), 0.14, "bandpass", 2400, 1800);
      };
      blast(0, 0.11);
      blast(0.14, 0.11);
      blast(0.28, 0.11);
      blast(0.42, 0.58);
    }),
    sadTrombone: effect((n) => {
      // Trompete triste clássico ("Wah - Wah - Wah - Waaah!") para traição da Unlucky Card!
      const notes = [
        [0, 62, 0.28, 61.5],
        [0.32, 61, 0.28, 60.5],
        [0.64, 60, 0.28, 59.5],
        [0.96, 59, 0.95, 55.2],
      ];
      notes.forEach(([t, m, dur, endM], idx) => {
        n(t, hz(m), dur, "sawtooth", 0.17, hz(endM));
        n(t, hz(m - 12), dur, "triangle", 0.15, hz(endM - 12));
        if (idx === 3) n(t + 0.12, hz(m) * 1.008, dur - 0.12, "sawtooth", 0.09, hz(endM) * 0.985);
      });
    }),
    cutMeme: effect((n, z, pack) => {
      const id = pack || prefs.cutSound || "nenhum";
      if (id === "bonk") {
        // Clássico "BONK!" cómico de desenho animado ao cortar um Ás ou 7
        n(0, 290, 0.055, "triangle", 0.42, 640);
        n(0.04, 580, 0.14, "sine", 0.36, 175);
        z(0, 0.04, 0.26, "bandpass", 1400, 600);
      } else if (id === "vineboom") {
        // Sub-bass pesado estilo Vine Boom!
        n(0, 128, 0.72, "sine", 0.78, 30);
        n(0, 66, 0.65, "triangle", 0.55, 24);
        n(0, 92, 0.22, "sawtooth", 0.14, 34);
        z(0, 0.28, 0.48, "lowpass", 900, 80);
      } else if (id === "cinema") {
        // BWAAAM dramático de trailer de cinema!
        [36, 43, 48, 55].forEach((m, i) => {
          n(0, hz(m) * (i % 2 ? 1.005 : 0.995), 0.95, "sawtooth", 0.13, hz(m) * 0.985);
        });
        n(0, 74, 0.85, "sine", 0.55, 36);
        z(0, 0.45, 0.25, "lowpass", 1200, 120);
      }
    }),
    trickWon: effect((n) => {
      [72, 76, 79, 84].forEach((m, i) => n(i * 0.05, hz(m), 0.12, "square", 0.07));
    }),
    trickLost: effect((n) => {
      n(0, hz(57), 0.1, "triangle", 0.14);
      n(0.08, hz(53), 0.16, "triangle", 0.14);
    }),
    // Falas: um "blá-blá" com uma nota por sílaba; os gritos têm som próprio
    emote: effect((n, z, text) => {
      text = String(text || "");
      if (/^FAH/.test(text)) {
        n(0, 330, 0.12, "sawtooth", 0.16, 760);
        n(0.1, 760, 0.75, "sawtooth", 0.2, 210);
        n(0.1, 771, 0.75, "square", 0.08, 205);
        z(0, 0.8, 0.12, "bandpass", 1500, 500);
      } else if (/^HUSS/.test(text)) {
        for (let i = 0; i < 3; i++) {
          n(i * 0.24, 190, 0.1, "sawtooth", 0.2, 120);
          z(i * 0.24 + 0.07, 0.13, 0.3, "highpass", 3800);
        }
      } else if (/^SIU/.test(text)) {
        n(0, 300, 0.2, "sawtooth", 0.16, 900);
        n(0.2, 900, 0.6, "sawtooth", 0.18, 260);
      } else {
        const letters = text.toLowerCase().normalize("NFD");
        const shout = text.length > 4 && !/[a-z]/.test(text.normalize("NFD"));
        const vowels = (letters.match(/[aeiou0-9]+/g) || ["o"]).slice(0, 9);
        vowels.forEach((v, i) => {
          const f = (shout ? 420 : 250) + (v.charCodeAt(0) % 7) * 34 + (i % 3) * 18;
          n(i * 0.085, f, 0.08, shout ? "sawtooth" : "square", shout ? 0.15 : 0.08, f * 0.82);
        });
      }
    }),

    // --- A carta do monte: suspense, naipe, valor, impacto, veredito ---
    charge: effect((n, z) => {
      // Coração a acelerar + subida de tensão até ao impacto (2,37 s depois)
      [0, 0.52, 0.98, 1.38, 1.7, 1.94, 2.11, 2.24].forEach((t, i) => {
        n(t, 78 + i * 5, 0.13, "sine", 0.5, 42);
        n(t + 0.09, 62 + i * 4, 0.1, "sine", 0.28, 38);
      });
      n(0, 70, 2.36, "sawtooth", 0.05, 560);
      z(0.4, 1.96, 0.02, "bandpass", 300, 5200);
      for (let i = 0; i < 26; i++) z(1.2 + i * 0.045, 0.035, 0.03 + i * 0.006, "highpass", 1800); // rufo
    }, true),
    tease: effect((n, z, step, high) => {
      z(0, 0.22, 0.4, "lowpass", 1600, 90);
      n(0, 120, 0.25, "square", 0.12, 55);
      const chord = step === 1 ? [62, 65, 69] : high ? [66, 70, 73, 78] : [63, 66, 70];
      chord.forEach((m, i) => n(0.02 + i * 0.03, hz(m), 0.5, "square", 0.055));
      if (high) for (let i = 0; i < 8; i++) n(0.2 + i * 0.05, hz(78 + (i % 4) * 3), 0.08, "square", 0.05);
    }, true),
    slam: effect((n, z) => {
      z(0, 0.5, 0.7, "lowpass", 3500, 60);
      n(0, 150, 0.6, "sine", 0.7, 30);
      n(0, 75, 0.35, "square", 0.16, 28);
    }),
    tick: effect((n, z, step) => n(0, hz(72 + step), 0.05, "square", 0.08)),
    verdict: effect((n, z, won, bullseye, unluckyFail) => {
      if (won) {
        if (bullseye && prefs.memeSfx !== false) {
          // Fanfarra airhorn épica no Bullseye!
          const blast = (at, dur) => {
            [65, 69, 72, 77].forEach((m, idx) => {
              const det = idx % 2 ? 1.006 : 0.994;
              n(at, hz(m) * det, dur, "sawtooth", 0.1, hz(m) * det * 1.01);
            });
          };
          blast(0, 0.1);
          blast(0.13, 0.1);
          blast(0.26, 0.1);
          blast(0.39, 0.45);
        }
        // Escadinha de vitória e chuva de moedas
        const offset = bullseye && prefs.memeSfx !== false ? 0.48 : 0;
        const run = bullseye ? [60, 64, 67, 72, 76, 79, 84, 88] : [60, 64, 67, 72, 76, 79];
        run.forEach((m, i) => {
          n(offset + i * 0.065, hz(m), 0.14, "square", 0.09);
          n(offset + i * 0.065, hz(m - 12), 0.14, "triangle", 0.12);
        });
        const end = offset + run.length * 0.065;
        [72, 76, 79, 84].forEach((m) => n(end, hz(m), 0.75, "square", 0.05));
        n(end, hz(48), 0.7, "triangle", 0.25);
        for (let i = 0; i < (bullseye ? 22 : 13); i++) {
          const t = end + 0.12 + i * 0.055 + Math.random() * 0.02;
          n(t, 1300 + Math.random() * 1300, 0.07, "square", 0.028, 2800);
        }
      } else if (unluckyFail && prefs.memeSfx !== false) {
        // Trompete triste ("Wah-Wah-Wah-Waaah!") quando a Unlucky Card trai!
        const notes = [
          [0, 62, 0.28, 61.5],
          [0.32, 61, 0.28, 60.5],
          [0.64, 60, 0.28, 59.5],
          [0.96, 59, 0.95, 55.2],
        ];
        notes.forEach(([t, m, dur, endM], idx) => {
          n(t, hz(m), dur, "sawtooth", 0.17, hz(endM));
          n(t, hz(m - 12), dur, "triangle", 0.15, hz(endM - 12));
          if (idx === 3) n(t + 0.12, hz(m) * 1.008, dur - 0.12, "sawtooth", 0.09, hz(endM) * 0.985);
        });
        n(0.96, 95, 0.7, "sine", 0.5, 34);
      } else {
        // Descida triste, com um baque no fim
        [67, 66, 65, 64].forEach((m, i) => n(i * 0.2, hz(m - 7), i === 3 ? 0.8 : 0.2, "sawtooth", 0.2, hz(m - (i === 3 ? 12 : 7.6))));
        n(0.6, 110, 0.8, "sine", 0.7, 34);
        z(0.6, 0.35, 0.2, "lowpass", 500, 60);
      }
    }),
    matchEnd: effect((n, z, won) => {
      const seq = won
        ? [[67, 0], [67, 0.12], [67, 0.24], [72, 0.36], [70, 0.66], [72, 0.84], [76, 1.0], [79, 1.16]]
        : [[69, 0], [67, 0.22], [65, 0.44], [62, 0.7]];
      seq.forEach(([m, t], i) => {
        const last = i === seq.length - 1;
        n(t, hz(m), last ? 1 : 0.2, "square", 0.09);
        n(t, hz(m - 12), last ? 1 : 0.2, "triangle", 0.16);
      });
    }),
  };

  // --- Música --------------------------------------------------------------
  // steps: semicolcheias por compasso. bass: distância à fundamental. arp: índice da nota do acorde.
  // lead: uma nota MIDI (ou null) por colcheia. form: [tem melodia?, qual?] em cada volta aos acordes.

  const _ = null;
  const TRACKS = {
    noite: {
      name: "Noite de cartas",
      bpm: 88,
      steps: 16,
      chords: [
        { root: 38, notes: [62, 65, 69, 72, 76] },
        { root: 34, notes: [62, 65, 69, 70, 74] },
        { root: 43, notes: [62, 65, 67, 70, 74] },
        { root: 33, notes: [61, 64, 67, 70, 73] },
      ],
      bass: [0, _, _, 0, _, _, 7, _, 0, _, _, 12, _, 7, _, _],
      arp: [0, _, 2, _, 3, _, 4, 3, _, 2, _, 1, 3, _, 2, _],
      kick: "x.......x..x....",
      snare: "....x.......x...",
      hat: "..x...x...x...x.",
      leadType: "square",
      leads: [
        [74, _, 77, _, 76, _, 72, _, 74, _, _, 70, _, _, 69, _, 70, _, 74, _, 72, 70, 69, 67, 69, _, _, _, 73, _, 76, _],
        [81, _, 79, 77, _, 76, 77, _, 74, _, _, _, 77, _, 74, _, 79, _, 77, _, 74, _, 70, _, 73, _, 76, _, 79, _, 76, 73],
      ],
      form: [_, 0, _, 1, 0, _],
    },
    arcade: {
      name: "Salão de jogos",
      bpm: 124,
      steps: 16,
      chords: [
        { root: 45, notes: [57, 60, 64, 69, 72] },
        { root: 41, notes: [57, 60, 65, 69, 72] },
        { root: 36, notes: [55, 60, 64, 67, 72] },
        { root: 43, notes: [55, 59, 62, 67, 71] },
      ],
      bass: [0, _, 12, _, 0, _, 12, _, 0, _, 12, _, 0, 7, 12, _],
      arp: [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1],
      kick: "x...x...x...x...",
      snare: "....x.......x..x",
      hat: "..x...x...x...x.",
      leadType: "square",
      leads: [
        [76, _, 76, 74, 72, _, 69, _, 72, _, 74, 76, _, 77, _, 72, 76, _, 79, _, 76, 74, 72, _, 74, _, 71, _, 67, _, 71, 74],
        [69, 72, 76, _, 81, _, 79, 76, 77, _, 76, _, 72, _, 69, _, 67, _, 72, _, 76, _, 74, 72, 74, 71, 74, _, 79, _, _, _],
      ],
      form: [_, 0, 0, 1, _, 1],
    },
    fado: {
      name: "Fado 8-bits",
      bpm: 104,
      steps: 12, // compasso a três tempos
      chords: [
        { root: 45, notes: [60, 64, 69, 72, 76] },
        { root: 40, notes: [59, 64, 68, 71, 76] },
        { root: 40, notes: [59, 62, 68, 71, 74] },
        { root: 45, notes: [60, 64, 69, 72, 76] },
        { root: 38, notes: [62, 65, 69, 74, 77] },
        { root: 45, notes: [60, 64, 69, 72, 76] },
        { root: 40, notes: [59, 62, 68, 71, 74] },
        { root: 45, notes: [60, 64, 69, 72, 76] },
      ],
      bass: [0, _, _, _, 7, _, _, _, 7, _, _, _],
      arp: [_, _, _, _, 1, 2, 3, _, 1, 2, 3, _],
      kick: "x...........",
      snare: "............",
      hat: "....x...x...",
      leadType: "triangle",
      leads: [
        [76, _, 77, 76, 74, 72, 71, _, _, 74, 72, 71, 68, _, 71, _, 76, _, 72, _, 71, 69, _, _,
          74, _, 77, 76, 74, 72, 76, _, 72, _, 69, _, 71, _, 74, 72, 71, 68, 69, _, _, _, _, _],
      ],
      form: [_, 0, 0],
    },
    boss: {
      name: "Boss Fight 8-bits",
      pass: true,
      bpm: 142,
      steps: 16,
      chords: [
        { root: 40, notes: [64, 67, 71, 74, 76] },
        { root: 36, notes: [60, 64, 67, 71, 76] },
        { root: 38, notes: [62, 66, 69, 72, 74] },
        { root: 35, notes: [59, 63, 66, 71, 75] },
      ],
      bass: [0, 0, 12, 0, 7, 0, 10, 12, 0, 0, 12, 0, 7, 10, 12, 7],
      arp: [0, 2, 4, 2, 1, 3, 4, 3, 0, 2, 4, 3, 1, 2, 3, 4],
      kick: "x..xx..xx..xx.x.",
      snare: "....x.......x...",
      hat: "x.x.x.x.x.x.x.x.",
      leadType: "square",
      leads: [
        [76, 76, _, 79, 78, 76, 74, _, 76, _, 79, 83, 81, _, 79, _, 74, 74, _, 78, 76, 74, 71, _, 75, _, 78, 83, _, 79, 78, _],
      ],
      form: [0, 0, _, 0],
    },
    casino: {
      name: "Casino Jazz 8-bits",
      pass: true,
      bpm: 112,
      steps: 16,
      chords: [
        { root: 41, notes: [65, 69, 72, 76, 79] },
        { root: 43, notes: [67, 71, 74, 77, 81] },
        { root: 40, notes: [64, 67, 71, 74, 79] },
        { root: 45, notes: [69, 72, 76, 79, 83] },
      ],
      bass: [0, _, _, 4, _, _, 7, _, 11, _, _, 7, _, _, 4, _],
      arp: [0, _, 2, 3, _, 4, _, 2, 1, _, 3, _, 4, 2, _, _],
      kick: "x.....x...x.....",
      snare: "....x.......x..x",
      hat: "..x..x..x..x..x.",
      leadType: "triangle",
      leads: [
        [76, _, 79, _, 77, 76, 74, _, 72, _, 76, _, 74, _, 71, _, 74, _, 79, _, 77, _, 76, 74, 72, _, 69, _, 72, _, _, _],
      ],
      form: [_, 0, 0],
    },
    finalboss: {
      name: "Final Boss 8-bits",
      pass: true,
      bpm: 154,
      steps: 16,
      chords: [
        { root: 45, notes: [69, 72, 76, 79, 81] },
        { root: 41, notes: [65, 69, 72, 76, 81] },
        { root: 43, notes: [67, 71, 74, 79, 83] },
        { root: 40, notes: [64, 68, 71, 76, 80] },
      ],
      bass: [0, 12, 0, 12, 7, 12, 10, 12, 0, 12, 0, 12, 7, 10, 12, 14],
      arp: [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 4, 2, 1, 3, 4, 3],
      kick: "x.x.x..xx.x.x..x",
      snare: "....x.......x...",
      hat: "xxxxxxxxxxxxxxxx",
      leadType: "square",
      leads: [
        [81, _, 81, 84, 83, _, 81, 79, 76, _, 79, 81, 84, _, 88, _, 86, _, 84, 83, 81, _, 79, 76, 80, _, 83, 88, _, 83, 80, _],
      ],
      form: [0, 0, 0, _],
    },
  };

  let step = 0;
  let nextAt = 0;
  let playing = null;

  function scheduleStep(track, s, at) {
    const len = 60 / track.bpm / 4;
    const inBar = s % track.steps;
    const bar = Math.floor(s / track.steps);
    const chordIdx = bar % track.chords.length;
    const chord = track.chords[chordIdx];
    const pass = Math.floor(bar / track.chords.length) % track.form.length;
    const out = musicFilter;

    const b = track.bass[inBar];
    if (b !== null) tone(out, at, hz(chord.root + b), len * 2.6, "triangle", 0.3);
    const a = track.arp[inBar];
    if (a !== null) tone(out, at, hz(chord.notes[a]), len * 1.8, "square", 0.035);
    if (inBar === 0) {
      chord.notes.slice(0, 3).forEach((m) => tone(out, at, hz(m), len * track.steps * 0.95, "triangle", 0.045));
    }
    const lead = track.form[pass] === null ? null : track.leads[track.form[pass]];
    if (lead && inBar % 2 === 0) {
      const note = lead[(chordIdx * track.steps + inBar) / 2];
      if (note) {
        tone(out, at, hz(note), len * 3.2, track.leadType, track.leadType === "square" ? 0.05 : 0.17);
        tone(out, at + len * 3, hz(note), len * 2.2, track.leadType, track.leadType === "square" ? 0.016 : 0.05); // eco
      }
    }
    if (track.kick[inBar] === "x") tone(out, at, 120, 0.13, "sine", 0.4, 42);
    if (track.snare[inBar] === "x") noise(out, at, 0.1, 0.09, "bandpass", 1900);
    if (track.hat[inBar] === "x") noise(out, at, 0.035, 0.05, "highpass", 6000);
  }

  function pump() {
    if (!unlocked || !ctx || ctx.state !== "running" || muted || prefs.music === 0 || document.hidden) {
      playing = null;
      return;
    }
    const track = TRACKS[prefs.track] || TRACKS.noite;
    if (playing !== track) {
      playing = track;
      step = 0;
      nextAt = ctx.currentTime + 0.1;
    }
    const len = 60 / track.bpm / 4;
    while (nextAt < ctx.currentTime + 0.35) {
      scheduleStep(track, step, nextAt);
      step += 1;
      nextAt += len;
    }
  }

  /** "tension" abafa a música enquanto a carta do monte é revelada. */
  function setMood(mood) {
    if (!ctx) return;
    const tense = mood === "tension";
    if (!tense && tensionBus) {
      tensionBus.disconnect();
      tensionBus = null;
    }
    musicFilter.frequency.setTargetAtTime(tense ? 260 : 5200, ctx.currentTime, tense ? 0.15 : 0.5);
    musicMood.gain.setTargetAtTime(tense ? 0.35 : 1, ctx.currentTime, tense ? 0.15 : 0.5);
  }

  function setMuted(value) {
    muted = value;
    syncVolumes();
  }

  function unlock() {
    if (!setup()) return;
    unlocked = true;
    if (ctx.state !== "running") ctx.resume().catch(() => {});
  }

  // capture: tem de correr antes de o próprio botão tocar o seu som
  for (const ev of ["pointerdown", "keydown", "click"]) document.addEventListener(ev, unlock, true);
  document.addEventListener("visibilitychange", syncVolumes);
  setInterval(pump, 80);

  global.SuecaAudio = { sfx, TRACKS, setMuted, setMood, syncVolumes, state: () => ({ unlocked, playing: playing && playing.name, ctx: ctx && ctx.state }) };
})(window);
