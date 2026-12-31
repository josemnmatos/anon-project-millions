/* Sueca Nuggers — Aspeto: preferências, pixel art das cartas, versos do baralho e mesas animadas.
 * Tudo é desenhado por código (0 imagens externas). */
(function (global) {
  "use strict";

  // =========================================================================
  // Opções disponíveis. Para juntar uma cor ou um padrão novo, basta acrescentar aqui.
  // =========================================================================

  // 4 tons, do mais escuro ao mais claro
  const TABLE_COLORS = {
    verde:    { name: "Feltro",     tones: ["#0b2e26", "#114238", "#195a4a", "#217560"] },
    azul:     { name: "Meia-noite", tones: ["#0f1836", "#182650", "#22386f", "#2f5093"] },
    vermelho: { name: "Vinho",      tones: ["#320f1b", "#4d1524", "#701f30", "#94303c"] },
    roxo:     { name: "Arcade",     tones: ["#1c1136", "#2e1d56", "#462f7a", "#61459c"] },
    laranja:  { name: "Pôr do sol", tones: ["#35170f", "#5a2614", "#883e1a", "#b05b26"] },
    carvao:   { name: "Carvão",     tones: ["#12151a", "#1c2128", "#2a313a", "#3b4550"] },
    sakura:   { name: "Sakura",     tones: ["#2e1024", "#4d1a3b", "#782b5c", "#ad4b88"], pass: true },
    cyber:    { name: "Cyberpunk",  tones: ["#0a1026", "#13224a", "#154673", "#187a9e"], pass: true },
    ouroreal: { name: "Ouro Real",  tones: ["#241806", "#3d290a", "#614110", "#8c5f18"], pass: true },
  };

  const TABLE_PATTERNS = {
    remoinho: { name: "Remoinho" },
    ondas:    { name: "Ondas" },
    xadrez:   { name: "Xadrez" },
    estrelas: { name: "Estrelas" },
    liso:     { name: "Liso" },
    brasas:   { name: "Brasas",       pass: true },
    matrix:   { name: "Chuva Matrix", pass: true },
    nebulosa: { name: "Nebulosa",     pass: true },
  };

  const BACK_COLORS = {
    vermelho: { name: "Vermelho", a: "#d63f4b", b: "#8f2038" },
    azul:     { name: "Azul",     a: "#3f7fd6", b: "#234a94" },
    verde:    { name: "Verde",    a: "#37a06a", b: "#1b5e48" },
    roxo:     { name: "Roxo",     a: "#8a5bd0", b: "#4f3090" },
    dourado:  { name: "Dourado",  a: "#f0b13a", b: "#b06a1c" },
    preto:    { name: "Preto",    a: "#4b5468", b: "#22273a" },
    turquesa: { name: "Turquesa", a: "#2be3d4", b: "#126d78", pass: true },
  };

  const BACK_PATTERNS = {
    pepita:    { name: "Nugget" },
    losangos:  { name: "Losangos" },
    xadrez:    { name: "Xadrez" },
    riscas:    { name: "Riscas" },
    naipes:    { name: "Naipes" },
    relampago: { name: "Relâmpago",      pass: true },
    diamante:  { name: "Diamante",       pass: true },
    chamas:    { name: "Chamas",         pass: true },
    coroa:     { name: "Coroa Real",     pass: true },
    estrela:   { name: "Brawl",          secret: "brawl" },
    dourado:   { name: "Nugget dourado", secret: "nugger" },
  };

  // Desenhos do Rei, da Dama e do Valete. "secret" diz que preferência os desbloqueia.
  const FIGURE_SETS = {
    classico: { name: "Clássicas" },
    brawl: { name: "Brawl", secret: "brawl" },
  };

  const PAPERS = {
    creme:      { name: "Creme",       bg: "#f6ecd2", trump: "#ffe9a3", edge: "#2a2438", ink: "#2a2f45", red: "#cf2f42" },
    branco:     { name: "Branco",      bg: "#ffffff", trump: "#fff0b8", edge: "#23283a", ink: "#20263c", red: "#d42a40" },
    rosa:       { name: "Rosa",        bg: "#ffdfe2", trump: "#ffe7a6", edge: "#4a2338", ink: "#3a2342", red: "#c9243f" },
    noite:      { name: "Noite",       bg: "#262c44", trump: "#4d4424", edge: "#0d1020", ink: "#e6ebfa", red: "#ff7281" },
    esmeralda:  { name: "Esmeralda",   bg: "#16382b", trump: "#3f5924", edge: "#071a12", ink: "#e4fff1", red: "#ff7d8a", pass: true },
    ouroantigo: { name: "Ouro Antigo", bg: "#f4d88c", trump: "#ffe96b", edge: "#452c08", ink: "#2b1b04", red: "#b81d2b", pass: true },
    neon:       { name: "Cyber Neon",  bg: "#161433", trump: "#3a2461", edge: "#08061a", ink: "#7df9ff", red: "#ff5cb8", pass: true },
  };

  // Cores do nome estilo Brawl Stars + 7 cores animadas exclusivas do Nugger Pass!
  const NAME_COLORS = {
    branco:     { name: "Clássico",      hex: "#f3f5fc" },
    amarelo:    { name: "Amarelo",       hex: "#ffd740" },
    rosa:       { name: "Rosa",          hex: "#ff6ec7" },
    azul:       { name: "Azul",          hex: "#4fc3ff" },
    verde:      { name: "Verde",         hex: "#4ef28b" },
    vermelho:   { name: "Vermelho",      hex: "#ff5a67" },
    roxo:       { name: "Roxo",          hex: "#b87cff" },
    laranja:    { name: "Laranja",       hex: "#ff9b3d" },
    turquesa:   { name: "Turquesa",      hex: "#3df2e6" },
    lima:       { name: "Lima",          hex: "#b7ff3c" },
    coral:      { name: "Coral",         hex: "#ff7d70" },
    dourado:    { name: "Dourado",       hex: "#ffcf54" },
    gelo:       { name: "Gelo Ártico",   hex: "#7ceeff", grad: true, pass: true },
    fogo:       { name: "Fogo / Lava",   hex: "#ff6b2b", grad: true, pass: true },
    toxico:     { name: "Tóxico",        hex: "#52ff7a", grad: true, pass: true },
    galaxia:    { name: "Galáxia",       hex: "#c47dff", grad: true, pass: true },
    plasma:     { name: "Plasma",        hex: "#61ccff", grad: true, pass: true },
    arcoiris:   { name: "Arco-Íris",     hex: "#ff6fd8", grad: true, pass: true },
    ourodivino: { name: "Ouro Divino",   hex: "#ffe46b", grad: true, pass: true },
  };

  // Estilos holográficos / foil nas cartas (estilo Balatro / Pokémon)
  const HOLO_STYLES = {
    nenhum:  { name: "Clássico",       hex: "#7c859e" },
    foil:    { name: "Foil Prata",     hex: "#d8e4f5", pass: true },
    prisma:  { name: "Prisma Holo",    hex: "#ff78dc", pass: true },
    ouro:    { name: "Ouro Líquido",   hex: "#ffd64f", pass: true },
    galaxia: { name: "Galáxia",        hex: "#b56bff", pass: true },
    cyber:   { name: "Neon Cyber",     hex: "#4cf2ff", pass: true },
  };

  // Efeitos visuais ao ganhar vazas gordas ou a partida (visíveis online!)
  const TRICK_FX = {
    nenhum:  { name: "Clássico",         icon: "✨" },
    raio:    { name: "Relâmpago",        icon: "⚡", pass: true },
    fogo:    { name: "Chamas",           icon: "🔥", pass: true },
    gelo:    { name: "Congelamento",     icon: "❄️", pass: true },
    nuggets: { name: "Chuva de Nuggets", icon: "🍗", pass: true },
  };

  // Packs de som ao cortar um Ás ou Bisca (7) com trunfo!
  const CUT_SOUNDS = {
    nenhum:   { name: "Clássico" },
    bonk:     { name: "Bonk 🏏",    pass: true },
    vineboom: { name: "Vine Boom 💥", pass: true },
    cinema:   { name: "Cinema 🎬",  pass: true },
  };

  // Ordenação da mão (Predefinido: Alternar cores Preto/Vermelho evitando naipes iguais lado a lado)
  const HAND_SORTS = {
    alternado: { name: "Alternar cores" },
    valor:     { name: "Por valor (A, 7…)" },
    fixo:      { name: "Ordem fixa" },
  };

  const DEFAULTS = {
    tableColor: "verde",
    tablePattern: "remoinho",
    backColor: "vermelho",
    backPattern: "pepita",
    paper: "creme",
    figures: "classico",
    nameColor: "branco",
    holoStyle: "nenhum",
    holoAll: false, // false = só Ases e 7s (Biscas); true = todas as cartas
    trickFx: "nenhum",
    cutSound: "nenhum",
    handSort: "alternado",
    brawl: false, // baralho secreto desbloqueado
    nugger: false, // verso e fala secretos desbloqueados
    fourColors: false,
    crt: true,
    memeSfx: true,
    turnVibrate: true,
    music: 0.5,
    sfx: 0.8,
    track: "noite",
  };

  const PREFS_KEY = "sueca_nuggers_prefs_v1";
  const prefs = Object.assign({}, DEFAULTS);

  function valid(key, value) {
    if (key === "tableColor") return value in TABLE_COLORS;
    if (key === "tablePattern") return value in TABLE_PATTERNS;
    if (key === "backColor") return value in BACK_COLORS;
    if (key === "backPattern") return value in BACK_PATTERNS;
    if (key === "paper") return value in PAPERS;
    if (key === "figures") return value in FIGURE_SETS;
    if (key === "nameColor") return value in NAME_COLORS;
    if (key === "holoStyle") return value in HOLO_STYLES;
    if (key === "trickFx") return value in TRICK_FX;
    if (key === "cutSound") return value in CUT_SOUNDS;
    if (key === "handSort") return value in HAND_SORTS;
    if (key === "music" || key === "sfx") return typeof value === "number" && value >= 0 && value <= 1;
    return typeof value === typeof DEFAULTS[key];
  }

  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
    for (const key of Object.keys(DEFAULTS)) if (valid(key, saved[key])) prefs[key] = saved[key];
  } catch (_) {}

  function setPref(key, value) {
    if (!(key in DEFAULTS) || !valid(key, value)) return;
    prefs[key] = value;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (_) {}
    apply();
  }

  // =========================================================================
  // Pixel art: cada letra é um píxel. "X" e "C" usam a cor do naipe.
  // =========================================================================

  const SUIT_ART = {
    C: [".XX...XX.", "XXXX.XXXX", "XXXXXXXXX", "XXXXXXXXX", "XXXXXXXXX", ".XXXXXXX.", "..XXXXX..", "...XXX...", "....X...."],
    E: ["....X....", "...XXX...", "..XXXXX..", ".XXXXXXX.", "XXXXXXXXX", "XXXXXXXXX", ".XX.X.XX.", "....X....", "...XXX..."],
    O: ["....X....", "...XXX...", "..XXXXX..", ".XXXXXXX.", "XXXXXXXXX", ".XXXXXXX.", "..XXXXX..", "...XXX...", "....X...."],
    P: ["...XXX...", "..XXXXX..", "..XXXXX..", ".X.XXX.X.", "XXX.X.XXX", "XXXXXXXXX", "XXX.X.XXX", ".X..X..X.", "...XXX..."],
  };

  const FIGURE_ART = {
    K: [
      "..G...G...G..", "..GG.GGG.GG..", "..GGGGGGGGG..", "..GCGGCGGCG..", "..HHHHHHHHH..",
      "..HSSSSSSSH..", "..HSOSSSOSH..", "..HSSSSSSSH..", "..HHSHHHSHH..", "..HHHOOOHHH..",
      "...HHHHHHH...", "..CCHHHHHCC..", ".CCCCHHHCCCC.", "CCCGCCHCCGCCC", "CCCGCCCCCGCCC",
    ],
    Q: [
      "......G......", "..G..GGG..G..", "..GGGGCGGGG..", "..HHHHHHHHH..", ".HHHSSSSSHHH.",
      ".HHSSSSSSSHH.", ".HHSOSSSOSHH.", ".HHSSSSSSSHH.", ".HHSSCCCSSHH.", ".HHHSSSSSHHH.",
      ".HHH.SSS.HHH.", ".HHCCSSSCCHH.", ".HCCCCGCCCCH.", ".CCCCCCCCCCC.", "CCCCCCCCCCCCC",
    ],
    J: [
      ".........WW..", "...CCCCCWW...", "..CCCCCCCWC..", ".CCCCCCCCCCC.", ".GGGGGGGGGGG.",
      "..HSSSSSSSH..", "..HSOSSSOSH..", "..HSSSSSSSH..", "..HSSSOOSSH..", "...SSSSSSS...",
      ".....SSS.....", "..CCCSSSCCC..", ".CCCCCGCCCCC.", "CCCCCCGCCCCCC", "CCCCCCGCCCCCC",
    ],
  };

  const STAR_ART = [
    ".....GG.....", ".....GG.....", "....GGGG....", "GGGGGLLGGGGG", ".GGGLLLLGGG.", "..GGLLLLGG..",
    "..GGGLLGGG..", "..GGGGGGGG..", ".GGGG..GGGG.", ".GG......GG.",
  ];

  const HAIR = { K: "#8d8796", Q: "#c9762a", J: "#6b4028" };

  const ICON_ART = {
    chat: ["XXXXXXXXX", "X.......X", "X.X.X.X.X", "X.......X", "XXXXXXXXX", ".XX......", ".X......."],
    menu: ["XXXXXXXXX", ".........", ".........", "XXXXXXXXX", ".........", ".........", "XXXXXXXXX"],
    close: ["XX...XX", "XXX.XXX", ".XXXXX.", "..XXX..", ".XXXXX.", "XXX.XXX", "XX...XX"],
    replay: ["...X.....", "..XX.....", ".XXXXXX..", "..XX...X.", "...X...X.", ".X.....X.", ".X....XX.", "..XXXXX.."],
  };

  const BOLT_ART = [
    ".....GGGG..", "....GGLLG..", "...GGLLG...", "..GGLLG....", ".GGLLLLGGG.",
    ".GGGGLLGG..", "....GGLLG..", "...GGLLG...", "..GGLLG....", ".GGG.......",
  ];
  const GEM_ART = [
    "...CCCCCC..", "..CCLLLLCC.", ".CCLLWWLLCC", "CCLLWWLLLLCC", ".CCLLLLLLCC",
    "..CCLLLLCC.", "...CCLLCC..", "....CCCC...", ".....CC....",
  ];
  const FLAME_ART = [
    ".....RR....", "....RRRR...", "...RROORR..", "..RROYYORR.", ".RROYYYYORR",
    ".RROYYYYORR", "..RROYYORR.", "...RRYYRR..", "....RRRR...",
  ];
  const CROWN_ART = [
    ".G...GG...G.", ".G..GLLG..G.", ".GG.GLLG.GG.", ".GGGGGGGGGG.", ".GGRGLLGRGG.",
    ".GGGGGGGGGG.", "..GGGGGGGG..", "..DDDDDDDD..",
  ];

  const NUGGET_ART = [
    "....DDDDDD....", "..DDGGGGGGDD..", ".DGGLLGGGGGGD.", ".DGLLGGGGGGGDD", "DGGLGGGGLGGGGD",
    "DGGGGGGLLGGGGD", "DGGGGGGGGGGGDD", ".DGGGDGGGGGDD.", ".DDGGGGGGDDD..", "...DDDDDDD....",
  ];
  const NUGGET_COLORS = { D: "#a85f16", G: "#f2a93b", L: "#ffe08a" };

  /** Converte um desenho em SVG, com um <path> por cor (nítido a qualquer tamanho). */
  function svgFrom(rows, colors, cls) {
    const paths = {};
    rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        const ch = row[x];
        let end = x;
        while (end < row.length && row[end] === ch) end++;
        if (ch !== ".") {
          const color = colors[ch] || "currentColor";
          paths[color] = (paths[color] || "") + "M" + x + " " + y + "h" + (end - x) + "v1h-" + (end - x) + "z";
        }
        x = end;
      }
    });
    return (
      '<svg class="px ' + cls + '" viewBox="0 0 ' + rows[0].length + " " + rows.length +
      '" shape-rendering="crispEdges" aria-hidden="true">' +
      Object.keys(paths).map((c) => '<path fill="' + c + '" d="' + paths[c] + '"/>').join("") +
      "</svg>"
    );
  }

  const suitCache = {};
  const figureCache = {};
  for (const s of Object.keys(SUIT_ART)) suitCache[s] = svgFrom(SUIT_ART[s], {}, "px-suit");
  for (const f of Object.keys(FIGURE_ART)) {
    figureCache[f] = svgFrom(
      FIGURE_ART[f],
      { G: "#f2a93b", S: "#f3c79b", H: HAIR[f], O: "#2a2438", W: "#ffffff" },
      "px-figure"
    );
  }

  const brawlCache = global.SuecaBrawlArt; // baralho secreto, em js/brawl-art.js

  function suitSvg(suit) {
    return suitCache[suit];
  }

  function cardCenter(card) {
    return (prefs.figures === "brawl" ? brawlCache : figureCache)[card[0]] || suitCache[card[1]];
  }

  // =========================================================================
  // Verso do baralho
  // =========================================================================

  const BACK_W = 34;
  const BACK_H = 49;

  function drawBack(patternId, colorId) {
    const cv = document.createElement("canvas");
    cv.width = BACK_W;
    cv.height = BACK_H;
    const g = cv.getContext("2d");
    const { a, b } = BACK_COLORS[colorId];
    const dot = (x, y, c) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); };
    const stamp = (rows, ox, oy, colorOf) => {
      rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) if (row[x] !== ".") dot(ox + x, oy + y, colorOf(row[x]));
      });
    };

    g.fillStyle = "#f6ecd2";
    g.fillRect(0, 0, BACK_W, BACK_H);
    g.fillStyle = b;
    g.fillRect(2, 2, BACK_W - 4, BACK_H - 4);

    for (let y = 3; y < BACK_H - 3; y++) {
      for (let x = 3; x < BACK_W - 3; x++) {
        const cx = x - 16.5;
        const cy = y - 24;
        let on = false;
        if (patternId === "losangos") on = (Math.abs((x + 3) % 8 - 4) + Math.abs(y % 8 - 4)) % 4 < 2;
        else if (patternId === "xadrez") on = (((x - 1) >> 2) + ((y + 1) >> 2)) % 2 === 0;
        else if (patternId === "riscas") on = ((x + y) >> 2) % 2 === 0;
        else if (patternId === "naipes") on = false;
        else if (patternId === "dourado") on = Math.floor((Math.atan2(cy, cx) + Math.PI) / (Math.PI / 12)) % 2 === 0;
        else if (patternId === "estrela" || patternId === "coroa" || patternId === "relampago") on = Math.floor((Math.atan2(cy, cx) + Math.PI) / (Math.PI / 8)) % 2 === 0;
        else if (patternId === "diamante") on = (Math.abs((x + 2) % 10 - 5) + Math.abs((y + 2) % 10 - 5)) % 5 < 2;
        else if (patternId === "chamas") on = ((x * 2 + y) >> 2) % 2 === 0 && y > 18;
        else on = (x + y) % 4 === 0 && (x - y + 60) % 4 === 0 && Math.abs(cx) + Math.abs(cy) > 14;
        if (on) dot(x, y, a);
      }
    }
    if (patternId === "naipes") {
      ["C", "E", "O", "P", "C", "E", "O", "P"].forEach((s, i) => {
        stamp(SUIT_ART[s], i % 2 ? 19 : 6, 4 + (i >> 1) * 11, () => a);
      });
    }
    if (patternId === "pepita") {
      g.fillStyle = a;
      g.fillRect(7, 16, 20, 17);
      g.fillRect(9, 14, 16, 21);
      stamp(NUGGET_ART, 10, 19, (ch) => NUGGET_COLORS[ch]);
    }
    if (patternId === "dourado") {
      const gold = { D: "#b8750a", G: "#ffc928", L: "#fff6c2" };
      // O mesmo nugget ao dobro do tamanho, com contorno escuro e brilhos
      const big = (ox, oy, colorOf) => NUGGET_ART.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          if (row[x] === ".") continue;
          g.fillStyle = colorOf(row[x]);
          g.fillRect(ox + x * 2, oy + y * 2, 2, 2);
        }
      });
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) big(3 + dx, 14 + dy, () => "#3d2204");
      big(3, 14, (ch) => gold[ch]);
      for (const [x, y] of [[7, 8], [26, 10], [8, 39], [25, 41]]) {
        g.fillStyle = "#fff6c2";
        g.fillRect(x - 1, y, 3, 1);
        g.fillRect(x, y - 1, 1, 3);
      }
    }
    if (patternId === "estrela") stamp(STAR_ART, 11, 19, (ch) => (ch === "L" ? "#fff2b0" : "#ffd21f"));
    if (patternId === "relampago") stamp(BOLT_ART, 11, 19, (ch) => (ch === "L" ? "#ffffff" : "#ffe042"));
    if (patternId === "diamante") stamp(GEM_ART, 11, 20, (ch) => (ch === "W" ? "#ffffff" : ch === "L" ? "#9ef4ff" : "#35b8e8"));
    if (patternId === "chamas") stamp(FLAME_ART, 11, 20, (ch) => (ch === "Y" ? "#fff394" : ch === "O" ? "#ff9824" : "#e6352e"));
    if (patternId === "coroa") stamp(CROWN_ART, 11, 20, (ch) => (ch === "L" ? "#fff6bd" : ch === "R" ? "#ff4d6d" : ch === "D" ? "#9c5e08" : "#ffd036"));
    return cv.toDataURL();
  }

  // =========================================================================
  // Mesa animada: canvas de baixa resolução, 4 cores com dithering
  // =========================================================================

  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);
  const PIXEL_SIZE = 5;
  const FRAME_MS = 90;

  function toPixel(hex) {
    const n = parseInt(hex.slice(1), 16);
    return (255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16); // ABGR
  }

  /** Pinta um fotograma do padrão num canvas qualquer (a mesa ou uma miniatura). */
  function paintTable(ctx, w, h, patternId, colorId, t, zoom) {
    const img = ctx.createImageData(w, h);
    const buf = new Uint32Array(img.data.buffer);
    const pal = TABLE_COLORS[colorId].tones.map(toPixel);
    const unit = 1 / (Math.max(w, h) * 0.5);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const bayer = BAYER[(y & 3) * 4 + (x & 3)];
        const u = (x - w / 2) * unit;
        const v = (y - h / 2) * unit;
        let level;
        if (patternId === "xadrez") {
          const size = 14 / zoom;
          const on = (Math.floor((x + t * 5) / size) + Math.floor((y + t * 5) / size)) & 1;
          level = (on ? 1.6 : 0.7) + 0.4 - (u * u + v * v);
        } else if (patternId === "ondas") {
          level = 1.45 + 1.35 * Math.sin(v * 11 + Math.sin(u * 5 + t * 0.5) * 1.5 + t * 0.6);
        } else if (patternId === "liso" || patternId === "estrelas" || patternId === "brasas" || patternId === "matrix") {
          level = (patternId === "liso" ? 2 : patternId === "brasas" ? 0.8 + (y / h) * 1.4 : 0.85) - (u * u + v * v) * 1.4;
        } else if (patternId === "nebulosa") {
          const w1 = Math.sin(u * 4.2 + t * 0.35) + Math.cos(v * 3.8 - t * 0.28);
          const w2 = Math.sin((u + v) * 5.0 - t * 0.22);
          level = 1.55 + 0.9 * w1 + 0.65 * w2;
        } else {
          // Remoinho: roda o plano conforme a distância ao centro e dobra-o três vezes
          const d = Math.sqrt(u * u + v * v);
          const ang = Math.atan2(v, u) + d * 3.4 - t * 0.12;
          let px = Math.cos(ang) * d * 2.6;
          let py = Math.sin(ang) * d * 2.6;
          for (let i = 1; i < 4; i++) {
            px += 0.55 * Math.sin(py * 1.7 * i + t * 0.33);
            py += 0.45 * Math.cos(px * 1.4 * i - t * 0.27);
          }
          level = 1.5 + 1.5 * Math.sin(px * 1.6 + py * 1.1);
        }
        const idx = Math.max(0, Math.min(3, Math.floor(level + bayer)));
        buf[y * w + x] = pal[idx];
      }
    }

    if (patternId === "estrelas" || patternId === "nebulosa") {
      const count = Math.round((w * h) / (patternId === "nebulosa" ? 160 : 130));
      for (let i = 0; i < count; i++) {
        const speed = 1 + (i % 3);
        const sx = Math.floor((i * 97.31 + t * speed * 1.6) % w);
        const sy = Math.floor((i * 53.77 + i * i * 0.37) % h);
        const twinkle = Math.sin(t * 1.5 + i) > -0.6;
        if (twinkle) buf[sy * w + sx] = i % 9 === 0 ? toPixel("#ffe08a") : i % 7 === 0 && patternId === "nebulosa" ? toPixel("#8ef4ff") : pal[Math.min(3, speed + 1)];
      }
    } else if (patternId === "brasas") {
      const count = Math.round((w * h) / 110);
      for (let i = 0; i < count; i++) {
        const speed = 2 + (i % 4);
        const sx = ((Math.floor(i * 73.1 + Math.sin(t * 1.8 + i) * 3) % w) + w) % w;
        const sy = ((Math.floor(h - ((i * 41.7 + t * speed * 3.8) % h)) % h) + h) % h;
        buf[sy * w + sx] = i % 3 === 0 ? toPixel("#ffdd66") : toPixel("#ff6a2b");
      }
    } else if (patternId === "matrix") {
      const cols = Math.max(12, Math.floor(w / 4));
      for (let c = 0; c < cols; c++) {
        const x = (c * 4 + (c % 2)) % w;
        const speed = 5 + (c * 7) % 8;
        const head = Math.floor((c * 29.3 + t * speed) % (h + 14));
        for (let k = 0; k < 10; k++) {
          const y = head - k;
          if (y >= 0 && y < h) {
            buf[y * w + x] = k === 0 ? toPixel("#caffd6") : k < 4 ? toPixel("#3ef07a") : toPixel("#146b36");
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  let canvas = null;
  let ctx2d = null;
  let clock = 20;
  let lastFrame = 0;
  const still = global.matchMedia ? global.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

  function resizeTable() {
    if (!canvas) return;
    canvas.width = Math.max(32, Math.ceil(global.innerWidth / PIXEL_SIZE));
    canvas.height = Math.max(32, Math.ceil(global.innerHeight / PIXEL_SIZE));
    drawTable();
  }

  function drawTable() {
    if (ctx2d) paintTable(ctx2d, canvas.width, canvas.height, prefs.tablePattern, prefs.tableColor, clock, 1);
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (still.matches || prefs.tablePattern === "liso" || now - lastFrame < FRAME_MS) return;
    clock += Math.min(0.25, (now - lastFrame) / 1000);
    lastFrame = now;
    drawTable();
  }

  // =========================================================================
  // Aplicar preferências à página
  // =========================================================================

  function apply() {
    const root = document.documentElement;
    const paper = PAPERS[prefs.paper];
    const dark = prefs.paper === "noite" || prefs.paper === "esmeralda" || prefs.paper === "neon";
    const set = (k, v) => root.style.setProperty(k, v);
    set("--card-bg", paper.bg);
    set("--card-trump", paper.trump);
    set("--card-edge", paper.edge);
    set("--suit-C", paper.red);
    set("--suit-E", paper.ink);
    set("--suit-O", prefs.fourColors ? (dark ? "#6bb6ff" : "#1f6fc4") : paper.red);
    set("--suit-P", prefs.fourColors ? (dark ? "#5fd693" : "#1d7d47") : paper.ink);
    set("--card-back", 'url("' + drawBack(prefs.backPattern, prefs.backColor) + '")');
    set("--table-dark", TABLE_COLORS[prefs.tableColor].tones[0]);
    root.classList.toggle("crt", prefs.crt);
    drawTable();
  }

  document.addEventListener("DOMContentLoaded", () => {
    canvas = document.createElement("canvas");
    canvas.id = "table-bg";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);
    ctx2d = canvas.getContext("2d");
    document.querySelectorAll("[data-px]").forEach((el) => {
      const name = el.dataset.px;
      el.innerHTML = name === "nugget"
        ? svgFrom(NUGGET_ART, NUGGET_COLORS, "px-nugget")
        : ICON_ART[name] ? svgFrom(ICON_ART[name], {}, "px-icon") : suitSvg(name);
    });
    apply();
    resizeTable();
    global.addEventListener("resize", resizeTable);
    requestAnimationFrame(loop);
  });

  global.SuecaLook = {
    prefs,
    setPref,
    suitSvg,
    cardCenter,
    nuggetSvg: () => svgFrom(NUGGET_ART, NUGGET_COLORS, "px-nugget"),
    drawBack,
    paintTable,
    TABLE_COLORS,
    TABLE_PATTERNS,
    BACK_COLORS,
    BACK_PATTERNS,
    FIGURE_SETS,
    PAPERS,
    NAME_COLORS,
    HOLO_STYLES,
    TRICK_FX,
    CUT_SOUNDS,
    HAND_SORTS,
    validNameColor: (id) => typeof id === "string" && id in NAME_COLORS,
    isGradColor: (id) => !!(typeof id === "string" && NAME_COLORS[id] && NAME_COLORS[id].grad),
  };
})(window);
