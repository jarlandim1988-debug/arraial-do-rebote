// Cena 3D do Arraial do Rebote. Os bichos vêm do Blender (bichos.js, gerado por modelos/bichos.py);
// arena, tambores, barracas e plateia são montados aqui. As regras ficam em regras.js; aqui só se desenha.
const Cena = (() => {
  const { K, N, T, CANTOS } = Regras;
  const ROT = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  const SINAL = [1, -1, -1, 1]; // para onde "u" cresce, visto de dentro do carrinho

  const BICHOS = [
    { id: 'capi', nome: 'Capi', especie: 'capivara', cor: '#f04b39' },
    { id: 'tuca', nome: 'Tuca', especie: 'tucano', cor: '#ffc72e' },
    { id: 'juba', nome: 'Juba', especie: 'jabuti', cor: '#3f8ff7' },
    { id: 'bolota', nome: 'Bolota', especie: 'tatu-bola', cor: '#ff7ab8' },
  ];
  const PALHA = '#efc765', MADEIRA = '#c4864a', CREME = '#fff1d6';

  const cor = h => new THREE.Color(h).convertSRGBToLinear();
  const suave = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a = 1, b = 0) => b + Math.random() * (a - b);

  let render, cena, cam, canvas, MAT, MAT_FITA, brilhoTex, calmo = false;
  let carros = [], ordem = [0, 1, 2, 3], arena = 'terreiro';
  let tambores = [], feno = [], faixas = [], luzes, fogo, seta, folhas, plateia, bandeiras, cordoes;
  let bolas = new Map(), reservaBolas = [], particulas, tempo = 0, tremor = 0, animo = 0;
  let sol, qualidade = 0, lento = 0, medidos = 0;

  // ---------- modelagem: junta muitas formas coloridas numa malha só ----------
  const esfera = (r = 1, a = 20, b = 14) => new THREE.SphereGeometry(r, a, b);
  const cilindro = (r1, r2, h, n = 20) => new THREE.CylinderGeometry(r1, r2, h, n);
  const cone = (r, h, n = 16) => new THREE.ConeGeometry(r, h, n);
  const caixa = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  const rosca = (R, r, arco = Math.PI * 2) => new THREE.TorusGeometry(R, r, 10, 30, arco);
  function almofada(w, h, d, r, a = 20, b = 14) {
    const g = esfera(r, a, b), p = g.attributes.position, s = v => (Math.abs(v) < 1e-5 ? 0 : Math.sign(v));
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      p.setXYZ(i, x + s(x) * (w / 2 - r), y + s(y) * (h / 2 - r), z + s(z) * (d / 2 - r));
    }
    return g;
  }

  class Kit {
    constructor() { this.p = []; this.n = []; this.c = []; }
    add(geo, tinta, pos = [0, 0, 0], giro = [0, 0, 0], esc = 1, contraste = 0.22) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      const q = giro.isQuaternion ? giro : new THREE.Quaternion().setFromEuler(new THREE.Euler(...giro));
      const e = typeof esc === 'number' ? [esc, esc, esc] : esc;
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), q, new THREE.Vector3(...e)));
      const P = g.attributes.position.array, M = g.attributes.normal.array, k = cor(tinta);
      let baixo = Infinity, alto = -Infinity;
      for (let i = 1; i < P.length; i += 3) { baixo = Math.min(baixo, P[i]); alto = Math.max(alto, P[i]); }
      for (let i = 0; i < P.length; i += 3) {
        // Base de cada peça um pouco mais escura: dá volume sem custar luz.
        const f = 1 - contraste * (1 - (P[i + 1] - baixo) / (alto - baixo || 1));
        this.p.push(P[i], P[i + 1], P[i + 2]); this.n.push(M[i], M[i + 1], M[i + 2]); this.c.push(k.r * f, k.g * f, k.b * f);
      }
      g.dispose();
      return this;
    }
    bola(tinta, pos, raio, giro) { return this.add(esfera(1), tinta, pos, giro, raio); }
    membro(tinta, a, b, r) {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      return this.add(almofada(r * 2, L + r * 2, r * 2, r * 0.98), tinta, A.add(B).multiplyScalar(0.5).toArray(), q);
    }
    geo() {
      const g = new THREE.BufferGeometry(), a = (n, v) => g.setAttribute(n, new THREE.Float32BufferAttribute(v, 3));
      a('position', this.p); a('normal', this.n); a('color', this.c);
      return g;
    }
    malha(sombra = true, mat = MAT) {
      const m = new THREE.Mesh(this.geo(), mat);
      m.castShadow = sombra; m.receiveShadow = true;
      return m;
    }
  }
  const grupo = (pai, ...filhos) => { const g = new THREE.Group(); filhos.forEach(f => g.add(f)); if (pai) pai.add(g); return g; };

  // ---------- texturas pintadas em canvas ----------
  function pintar(w, h, fn) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    fn(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
    return t;
  }
  function sorte(s) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

  function flor(x, px, py, r, petala, miolo, n = 6) {
    x.fillStyle = petala;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      x.beginPath(); x.ellipse(px + Math.cos(a) * r * 0.62, py + Math.sin(a) * r * 0.62, r * 0.46, r * 0.3, a, 0, 7); x.fill();
    }
    x.fillStyle = miolo; x.beginPath(); x.arc(px, py, r * 0.3, 0, 7); x.fill();
  }
  function folha(x, px, py, r, a, tinta) {
    x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = tinta;
    x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(r * 0.5, -r * 0.45, r, 0); x.quadraticCurveTo(r * 0.5, r * 0.45, 0, 0); x.fill(); x.restore();
  }

  // Colcha de retalhos de chita, em petróleo, para a laranja saltar aos olhos.
  const colcha = () => pintar(2048, 2048, (x, W) => {
    const n = 8, s = W / n, r = sorte(11);
    const fundos = ['#12666c', '#17777b', '#0e565f', '#1d8583'], claros = ['#2b9691', '#1c7f82', '#37a39b'];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const X = i * s, Y = j * s, f = fundos[(i * 3 + j * 5 + (i * j) % 3) % 4], c = claros[(i + j * 2) % 3], tipo = (i * 2 + j * 3 + (i >> 1)) % 5;
      x.save(); x.beginPath(); x.rect(X, Y, s, s); x.clip();
      x.fillStyle = f; x.fillRect(X, Y, s, s);
      if (tipo === 0) for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
        x.fillStyle = c; x.beginPath(); x.arc(X + (a + 0.5 + (b % 2) * 0.5) * s / 6, Y + (b + 0.5) * s / 6, 8, 0, 7); x.fill();
      } else if (tipo === 1) {
        x.fillStyle = c; x.globalAlpha = 0.45;
        for (let a = 0; a < 4; a++) { x.fillRect(X + a * s / 4, Y, s / 8, s); x.fillRect(X, Y + a * s / 4, s, s / 8); }
      } else if (tipo === 2) {
        for (let a = 0; a < 3; a++) folha(x, X + s / 2, Y + s / 2, s * 0.46, a * 2.1 + i, c);
        flor(x, X + s / 2, Y + s / 2, s * 0.3, '#dd7a63', '#f4d58a');
        flor(x, X + s * 0.12, Y + s * 0.14, s * 0.12, '#cfe3d2', '#e59a5c', 5);
        flor(x, X + s * 0.88, Y + s * 0.86, s * 0.12, '#cfe3d2', '#e59a5c', 5);
      } else if (tipo === 3) {
        x.strokeStyle = c; x.lineWidth = 11; x.globalAlpha = 0.6;
        for (let a = -1; a < 9; a++) { x.beginPath(); x.moveTo(X + a * s / 5, Y); x.lineTo(X + a * s / 5 - s, Y + s); x.stroke(); }
      } else for (let a = 0; a < 7; a++) {
        flor(x, X + (0.14 + r() * 0.72) * s, Y + (0.1 + a * 0.13) * s, s * 0.075, a % 3 ? c : '#cfe3d2', '#e9c676', 5);
      }
      x.restore();
    }
    // Rosácea no centro, em tons do próprio pano.
    x.globalAlpha = 0.9;
    x.fillStyle = '#0e565f'; x.beginPath(); x.arc(W / 2, W / 2, 330, 0, 7); x.fill();
    for (let i = 0; i < 12; i++) folha(x, W / 2, W / 2, 312, i * Math.PI / 6, i % 2 ? '#2b9691' : '#4fb5a8');
    x.fillStyle = '#dcecd9'; x.beginPath(); x.arc(W / 2, W / 2, 74, 0, 7); x.fill();
    flor(x, W / 2, W / 2, 92, '#dd7a63', '#f4d58a', 8);
    // Pesponto.
    x.globalAlpha = 0.6; x.strokeStyle = '#eee0ba'; x.lineWidth = 4; x.setLineDash([20, 14]);
    for (let i = 0; i <= n; i++) for (const o of [-9, 9]) {
      x.beginPath(); x.moveTo(i * s + o, 0); x.lineTo(i * s + o, W); x.moveTo(0, i * s + o); x.lineTo(W, i * s + o); x.stroke();
    }
  });

  const chao = () => pintar(1024, 1024, (x, W) => {
    const r = sorte(5), g = x.createRadialGradient(W / 2, W * 0.5, W * 0.1, W / 2, W * 0.5, W * 0.52);
    g.addColorStop(0, '#b9573b'); g.addColorStop(0.3, '#9c4433'); g.addColorStop(0.62, '#5c2532'); g.addColorStop(1, '#2a1220');
    x.fillStyle = g; x.fillRect(0, 0, W, W);
    for (let i = 0; i < 1500; i++) {
      x.globalAlpha = 0.05 + r() * 0.09; x.fillStyle = r() > 0.5 ? '#ffd9a0' : '#3a1020';
      x.beginPath(); x.ellipse(r() * W, r() * W, 2 + r() * 9, 1 + r() * 4, r() * 3, 0, 7); x.fill();
    }
    x.globalAlpha = 0.85;
    const papel = ['#ffc72e', '#fff1d6', '#2b9691', '#ff7ab8', '#e8402f'];
    for (let i = 0; i < 420; i++) {
      x.save(); x.translate(W / 2 + (r() - 0.5) * W * 0.62, W / 2 + (r() - 0.5) * W * 0.62); x.rotate(r() * 6);
      x.fillStyle = papel[i % 5]; x.fillRect(0, 0, 3.4, 2); x.restore();
    }
  });

  const faixaTex = () => pintar(512, 128, (x, W, H) => {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#d2d2d2';
    for (let i = -2; i < 18; i++) { x.beginPath(); x.moveTo(i * 32, 0); x.lineTo(i * 32 + 16, 0); x.lineTo(i * 32 - 16, H); x.lineTo(i * 32 - 32, H); x.fill(); }
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  });

  // ---------- bichos (malhas e texturas feitas no Blender) ----------
  const abrir = (t, Tipo) => new Tipo(Uint8Array.from(atob(t), c => c.charCodeAt(0)).buffer);
  function malhaDoBlender(d, mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(abrir(d.p, Int16Array), v => v / 8000), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(abrir(d.m, Int8Array), v => v / 127), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(abrir(d.u, Uint16Array), 2, true));
    g.setIndex(new THREE.BufferAttribute(abrir(d.i, Uint16Array), 1));
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  async function texturaDoBlender(uri) {
    const img = new Image(); img.src = uri; await img.decode();
    const t = new THREE.Texture(img);
    t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  }
  let texturas = [];

  // Corpo, cabeça e braços giram nos próprios pivôs; olhos e boca têm três versões, e só uma aparece.
  function criarBicho(i) {
    const d = BICHOS_3D[BICHOS[i].id], mat = new THREE.MeshStandardMaterial({ map: texturas[i], roughness: 0.68 }), g = grupo(), p = {};
    for (const nome in d.partes) p[nome] = malhaDoBlender(d.partes[nome], mat);
    const cabeca = grupo(g, p.cabeca, p.olhos0, p.olhos1, p.olhos2, p.boca0, p.boca1, p.boca2);
    cabeca.position.set(...d.pivos.cabeca);
    const bracos = [p.braco0, p.braco1];
    bracos.forEach((b, j) => b.position.set(...d.pivos['braco' + j]));
    g.add(p.corpo, ...bracos);
    const cara = (olhos, boca) => { for (let j = 0; j < 3; j++) { p['olhos' + j].visible = j === olhos; p['boca' + j].visible = j === boca; } };
    cara(0, 0);
    return { g, corpo: p.corpo, cabeca, bracos, cara, asa: BICHOS[i].id === 'tuca', altura: d.pivos.cabeca[1], pisca: 1 + i };
  }

  // Carrinho de rolimã com para-choque listrado; anda de lado, virado para o centro.
  function criarCarro(i) {
    const c = BICHOS[i].cor, k = new Kit(), g = grupo(cena), base = grupo(g), rodas = [];
    const n = 7, L = 3.5;
    for (let j = 0; j < n; j++) k.add(cilindro(0.55, 0.55, L / n, 20), j % 2 ? CREME : c, [(j - 3) * L / n, 0.62, 0], [0, 0, Math.PI / 2]);
    for (const s of [-1, 1]) k.bola(c, [s * L / 2, 0.62, 0], [0.17, 0.55, 0.55]);
    k.add(almofada(3.1, 0.2, 2.5, 0.09), MADEIRA, [0, 0.62, 1.75]);
    for (const z of [1.0, 1.75, 2.5]) k.add(caixa(3.0, 0.02, 0.05), '#8f5a2e', [0, 0.725, z]);
    for (const s of [-1, 1]) k.add(caixa(0.18, 0.16, 2.2), '#8f5a2e', [s * 1.15, 0.46, 1.4]);
    k.add(cilindro(0.07, 0.07, 0.95, 8), '#8f5a2e', [0, 1.0, 1.16]).add(cilindro(0.09, 0.09, 1.6, 10), c, [0, 1.46, 1.16], [0, 0, Math.PI / 2]);
    k.add(cilindro(0.045, 0.045, 1.9, 6), CREME, [1.35, 1.6, 2.75]);
    for (const [y, t] of [[2.32, c], [1.98, CREME]]) k.add(caixa(0.05, 0.32, 0.6), t, [1.35, y, 3.07]);
    base.add(k.malha());
    const roda = new Kit().add(cilindro(0.36, 0.36, 0.22, 18), '#33262a', [0, 0, 0], [Math.PI / 2, 0, 0])
      .add(cilindro(0.17, 0.17, 0.26, 12), '#d8d2c4', [0, 0, 0], [Math.PI / 2, 0, 0]).add(caixa(0.6, 0.07, 0.24), '#8d8577').geo();
    for (const x of [-1.15, 1.15]) for (const z of [0.8, 2.65]) {
      const m = new THREE.Mesh(roda, MAT); m.position.set(x, 0.36, z); m.castShadow = true; base.add(m); rodas.push(m);
    }
    const bicho = criarBicho(i);
    bicho.g.position.set(0, 0.7, 2.02); bicho.g.scale.setScalar(0.9); base.add(bicho.g);
    return { g, base, bicho, rodas, alegre: 0, triste: 0, recuo: 0, chute: 0, olhar: 0, tomba: 0, fase: i * 1.7 };
  }

  // ---------- cenário ----------
  function criarTambor(i) {
    const [x, z] = CANTOS[i], R = K.tamborR, k = new Kit(), g = grupo(cena);
    k.add(cilindro(R - 0.12, R - 0.12, 1.7, 36), '#b8322c', [0, 0.9, 0]);
    for (let j = 0; j < 16; j++) {
      const a = j / 16 * Math.PI * 2;
      k.add(caixa(0.09, 1.62, 0.06), CREME, [Math.cos(a) * (R - 0.09), 0.9, Math.sin(a) * (R - 0.09)], new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a + Math.PI / 2, j % 2 ? 0.52 : -0.52, 'YXZ')));
    }
    for (const y of [0.16, 1.68]) k.add(cilindro(R, R, 0.3, 36), '#e2a250', [0, y, 0]);
    k.add(cilindro(R - 0.2, R - 0.2, 0.08, 36), '#f7e6c0', [0, 1.86, 0]).add(rosca(R - 0.75, 0.05), '#d9b77d', [0, 1.9, 0], [Math.PI / 2, 0, 0]);
    k.add(cilindro(0.75, 0.95, 0.3, 18), '#8f5a2e', [0, 2.02, 0]);
    const corpo = k.malha(); g.add(corpo); g.position.set(x, 0, z);
    // Canhão de bambu: gira para mostrar de onde e para onde vem a laranja.
    const b = new Kit(), verde = '#8dbb4a';
    b.add(cilindro(0.66, 0.72, 3.1, 18), verde, [0, 0, -0.55], [Math.PI / 2, 0, 0]);
    for (const y of [-2.02, -1.1, -0.2, 0.75]) b.add(cilindro(0.76, 0.76, 0.16, 18), '#5f8f35', [0, 0, y], [Math.PI / 2, 0, 0]);
    b.add(cilindro(0.55, 0.55, 0.05, 18), '#1d2418', [0, 0, -2.11], [Math.PI / 2, 0, 0], 1, 0);
    const cano = b.malha(); const eixo = grupo(g, cano); eixo.position.y = 2.75;
    const olhar = Math.atan2(x, z);
    eixo.rotation.y = olhar;
    return { g, corpo, eixo, cano, giro: olhar, batida: 0, coice: 0 };
  }

  function barraca(k, x, z, giro, a, b) {
    const Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), giro);
    const em = (geo, t, p, r = [0, 0, 0], e = 1) => {
      const v = new THREE.Vector3(...p).applyQuaternion(Q);
      k.add(geo, t, [x + v.x, v.y, z + v.z], Q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...r))), e);
    };
    em(caixa(6, 1.5, 1.5), '#a5642f', [0, 0.75, 1]); em(caixa(6.4, 0.18, 1.9), '#e2a250', [0, 1.55, 1]);
    for (let i = 0; i < 6; i++) em(caixa(0.94, 1.1, 0.06), i % 2 ? CREME : a, [(i - 2.5), 0.72, 1.78]);
    for (const s of [-1, 1]) for (const d of [-1.3, 1.6]) em(cilindro(0.11, 0.11, 4.2, 8), '#8f5a2e', [s * 2.95, 2.1, d]);
    for (let i = 0; i < 8; i++) {
      const t = i % 2 ? CREME : b, X = (i - 3.5) * 0.86;
      em(caixa(0.86, 0.1, 2.5), t, [X, 4.55, 1.2], [0.42, 0, 0]); em(caixa(0.86, 0.1, 2.3), t, [X, 4.6, -0.98], [-0.42, 0, 0]);
      em(cilindro(0.43, 0.43, 0.1, 16), t, [X, 4.0, 2.38], [Math.PI / 2, 0, 0]);
    }
    const doces = ['#d9252f', '#ffc72e', '#d9252f', '#f6e3b0', '#e8772e', '#ffc72e'];
    doces.forEach((t, i) => { em(esfera(0.27, 12, 9), t, [(i - 2.5) * 0.92, 1.9, 1.05 + (i % 2) * 0.4]); em(cilindro(0.03, 0.03, 0.5, 5), CREME, [(i - 2.5) * 0.92, 2.28, 1.05 + (i % 2) * 0.4]); });
  }

  const POSTES = [[-14.4, -14.4], [14.4, -14.4], [-14.6, 14.6], [14.6, 14.6]];
  function cenario() {
    const terra = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), new THREE.MeshStandardMaterial({ map: chao(), roughness: 1 }));
    terra.rotation.x = -Math.PI / 2; terra.position.y = -0.04; terra.receiveShadow = true; cena.add(terra);
    const pano = new THREE.Mesh(new THREE.PlaneGeometry(17.4, 17.4), new THREE.MeshStandardMaterial({ map: colcha(), roughness: 0.95 }));
    pano.rotation.x = -Math.PI / 2; pano.receiveShadow = true; cena.add(pano);

    const tex = faixaTex();
    for (let s = 0; s < 4; s++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(17.4, 3.8), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
      m.rotation.x = -Math.PI / 2; m.position.z = 10.6; m.receiveShadow = true;
      const g = grupo(cena, m); g.rotation.y = ROT[s]; faixas.push(m);
    }

    const k = new Kit();
    for (let s = 0; s < 4; s++) {
      const [nx, nz] = N[s], ao = s % 2 ? [0, Math.PI / 2, 0] : [0, 0, 0];
      k.add(caixa(15.6, 0.62, 0.42), MADEIRA, [nx * 12.55, 0.31, nz * 12.55], ao);
      k.add(caixa(15.6, 0.1, 0.56), '#e2a250', [nx * 12.55, 0.66, nz * 12.55], ao);
      k.add(caixa(15.8, 0.07, 0.16), CREME, [nx * 8.72, 0.03, nz * 8.72], ao, 1, 0);
    }
    POSTES.forEach(([x, z], i) => {
      // Pau de fita: mastro com listras em espiral.
      const cores = ['#e8402f', CREME, '#2b9691', '#ffc72e'], alto = 8;
      for (let j = 0; j < 16; j++) k.add(cilindro(0.2, 0.2, alto / 16 + 0.02, 10), cores[(j + i) % 4], [x, (j + 0.5) * alto / 16, z], [0, 0, 0], 1, 0);
      // Balãozinho de papel no topo.
      const t = [['#ff7ab8', '#ffc72e'], ['#2b9691', '#fff1d6'], ['#ffc72e', '#e8402f'], ['#e8402f', '#fff1d6']][i];
      k.add(cone(0.85, 1.0, 6), t[0], [x, 9.6, z]).add(cilindro(0.85, 0.85, 0.35, 6), t[1], [x, 8.95, z]).add(cone(0.85, 1.0, 6), t[0], [x, 8.3, z], [Math.PI, 0, 0]);
    });
    barraca(k, -9.6, -21, 0.12, '#e8402f', '#e8402f'); barraca(k, 9.6, -21, -0.12, '#2b9691', '#1d8583');
    barraca(k, -22.5, -4, Math.PI / 2 - 0.1, '#ffc72e', '#f2a72b'); barraca(k, 22.5, -4, -Math.PI / 2 + 0.1, '#ff7ab8', '#e2559b');
    barraca(k, -22.5, 9, Math.PI / 2, '#2b9691', '#1d8583'); barraca(k, 22.5, 9, -Math.PI / 2, '#e8402f', '#e8402f');
    // Mastro do arraial, no fundo.
    k.add(cilindro(0.26, 0.32, 13, 12), CREME, [0, 6.5, -24]).add(almofada(3.6, 2.4, 0.3, 0.14), '#1d8583', [0, 11.6, -23.8]);
    k.add(cone(0.7, 1.3, 12), '#ffc72e', [0, 11.6, -23.55], [Math.PI / 2, 0, 0], [1, 0.25, 1]);
    const r = sorte(23), mata = new Kit();
    for (let i = 0; i < 26; i++) {
      const lado = i % 2 ? 1 : -1, x = lado * (27 + r() * 14), z = -34 + r() * 56, e = 2.2 + r() * 1.6;
      mata.add(cilindro(0.35, 0.5, 3, 7), '#5b2f28', [x, 1.5, z]);
      mata.add(esfera(1, 12, 8), '#1f5a4e', [x, 3.6 + e * 0.3, z], [0, i, 0], [e, e * 0.85, e], 0.5); mata.add(esfera(1, 12, 8), '#2a7462', [x - 0.6, 4.4 + e * 0.5, z + 0.4], [0, i, 0], [e * 0.7, e * 0.6, e * 0.7], 0.4);
    }
    cena.add(mata.malha(false));
    barraca(k, -9.5, 33, Math.PI + 0.15, '#ffc72e', '#f2a72b'); barraca(k, 9.5, 34, Math.PI - 0.15, '#2b9691', '#1d8583');
    for (const [x, z, a] of [[-17, 14, 0.3], [17.5, 15, -0.5], [-13, 26.5, 0.4], [13.5, 27.5, -0.3], [-16.5, -17.5, 0.8], [16.8, -17.2, -0.7]]) {
      k.add(almofada(3, 1.4, 1.5, 0.16), '#e0b049', [x, 0.7, z], [0, a, 0]); k.add(almofada(2.6, 1.2, 1.4, 0.16), '#edc464', [x + 0.2, 1.95, z], [0, a + 0.4, 0]);
    }
    const m = k.malha(); cena.add(m);
  }

  // Cordões de bandeirinhas e lâmpadas, com a barriga da corda.
  function varais() {
    const fios = [
      [[-14.4, 7.6, -14.4], [14.4, 7.6, -14.4], 2.0, 22], [[-14.4, 7.6, -14.4], [-14.6, 7.6, 14.6], 1.6, 20], [[14.4, 7.6, -14.4], [14.6, 7.6, 14.6], 1.6, 20],
      [[0, 12.6, -24], [-14.4, 7.8, -14.4], 1.6, 14], [[0, 12.6, -24], [14.4, 7.8, -14.4], 1.6, 14],
      [[-14.4, 7.6, -14.4], [-31, 8.5, -16], 1.6, 13], [[14.4, 7.6, -14.4], [31, 8.5, -16], 1.6, 13],
      [[-14.6, 7.6, 14.6], [-31, 8, 11], 1.6, 13], [[14.6, 7.6, 14.6], [31, 8, 11], 1.6, 13],
      [[0, 12.6, -24], [-26, 9, -28], 1.8, 18], [[0, 12.6, -24], [26, 9, -28], 1.8, 18],
    ];
    const pts = [], lamp = [], linhas = [];
    fios.forEach(([a, b, barriga, n], f) => {
      const em = t => new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - barriga * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t);
      const giro = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
      for (let i = 0; i < 24; i++) linhas.push(em(i / 24), em((i + 1) / 24));
      for (let i = 0; i < n; i++) pts.push({ p: em((i + 0.5) / n), giro, c: (i + f) % 5, fase: i * 0.7 + f });
      for (let i = 1; i < n; i += 2) lamp.push(em(i / n));
    });
    cena.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(linhas), new THREE.LineBasicMaterial({ color: cor('#e9cfa0') })));
    const s = new THREE.Shape(); // bandeirinha: retângulo com o corte em V embaixo
    s.moveTo(-0.46, 0); s.lineTo(0.46, 0); s.lineTo(0.46, -1.15); s.lineTo(0, -0.78); s.lineTo(-0.46, -1.15); s.closePath();
    const im = new THREE.InstancedMesh(new THREE.ShapeGeometry(s), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 }), pts.length);
    const cs = ['#e8402f', '#ffc72e', '#fff1d6', '#2b9691', '#ff7ab8'].map(cor);
    pts.forEach((q, i) => im.setColorAt(i, cs[q.c]));
    im.frustumCulled = false; cena.add(im);
    bandeiras = { im, pts };
    const bulbo = new THREE.InstancedMesh(esfera(0.17, 10, 8), new THREE.MeshBasicMaterial({ color: cor('#fff0b8') }), lamp.length), M = new THREE.Matrix4();
    lamp.forEach((p, i) => bulbo.setMatrixAt(i, M.makeTranslation(p.x, p.y - 0.2, p.z)));
    bulbo.frustumCulled = false; cena.add(bulbo);
    cordoes = brilhos(lamp.map(p => [p.x, p.y - 0.2, p.z]), 2.1, '#ffb347', 0.55);
  }

  // Halos de luz somados à imagem.
  function brilhos(pos, tam, tinta, opac) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos.flat(), 3));
    const c = cor(tinta), cs = []; pos.forEach(() => cs.push(c.r, c.g, c.b));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ map: brilhoTex, size: 1, vertexColors: true, transparent: true, opacity: opac, blending: THREE.AdditiveBlending, depthWrite: false }));
    p.userData.tam = tam; p.frustumCulled = false; cena.add(p);
    return p;
  }

  // As lâmpadas atrás de cada gol são as vidas: apagam uma a uma.
  function criarLuzes() {
    const im = new THREE.InstancedMesh(esfera(0.31, 14, 10), new THREE.MeshBasicMaterial(), 40), M = new THREE.Matrix4(), pos = [];
    for (let s = 0; s < 4; s++) for (let i = 0; i < 10; i++) {
      const u = (i - 4.5) * 1.42, x = N[s][0] * 12.55 + T[s][0] * u, z = N[s][1] * 12.55 + T[s][1] * u;
      im.setMatrixAt(s * 10 + i, M.makeTranslation(x, 0.95, z)); im.setColorAt(s * 10 + i, cor('#ffffff')); pos.push([x, 0.95, z]);
    }
    im.frustumCulled = false; cena.add(im);
    return { im, halo: brilhos(pos, 2.3, '#ffffff', 0.7), acesas: [-1, -1, -1, -1] };
  }
  function acender(lado, n) {
    if (luzes.acesas[lado] === n) return;
    luzes.acesas[lado] = n;
    const viva = cor(BICHOS[ordem[lado]].cor), clara = viva.clone().lerp(cor('#ffffff'), 0.22), morta = cor('#3b2a2c'), h = luzes.halo.geometry.attributes.color;
    for (let i = 0; i < 10; i++) {
      const on = i < n, j = lado * 10 + i;
      luzes.im.setColorAt(j, on ? clara : morta);
      h.setXYZ(j, on ? viva.r : 0, on ? viva.g : 0, on ? viva.b : 0);
    }
    luzes.im.instanceColor.needsUpdate = true; h.needsUpdate = true;
  }

  function criarFeno(s) {
    const k = new Kit(), r = sorte(7);
    k.add(almofada(3.3, 1.55, 1.5, 0.2), '#e6b84f', [0, 0, 0]);
    for (const x of [-0.8, 0.8]) k.add(caixa(0.1, 1.6, 1.56), '#b0552b', [x, 0, 0]);
    for (let i = 0; i < 46; i++) k.add(caixa(0.05, 0.05, 0.5 + r() * 0.4), i % 2 ? '#f6d98a' : '#c9953a', [(r() - 0.5) * 3, i % 3 ? 0.77 : (r() - 0.5) * 1.3, i % 3 ? (r() - 0.5) * 1.3 : -0.75], [r(), r() * 6, r()]);
    const geo = k.geo(), g = grupo(cena), fardos = [];
    for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(geo, MAT); m.castShadow = m.receiveShadow = true; m.position.set((i - 2) * 3.28, 9, 9.65); g.add(m); fardos.push({ m, y: 0, v: 0, espera: 0 }); }
    g.rotation.y = ROT[s]; g.visible = false;
    return { g, fardos, caindo: false };
  }

  function criarFogo() {
    const k = new Kit(), g = grupo(cena), r = sorte(3);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.bola(i % 2 ? '#8d6f69' : '#a68a80', [Math.cos(a) * 1.46, 0.24, Math.sin(a) * 1.46], [0.38, 0.34 + r() * 0.1, 0.34]); }
    k.add(cilindro(1.3, 1.3, 0.1, 20), '#3b1a18', [0, 0.05, 0]);
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + 0.2; k.membro(i % 2 ? '#8a4d2a' : '#6f3a22', [Math.cos(a) * 1.05, 0.2, Math.sin(a) * 1.05], [Math.cos(a) * 0.1, 1.75, Math.sin(a) * 0.1], 0.17); }
    g.add(k.malha());
    const gota = esfera(1, 16, 14), p = gota.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), f = y > 0 ? Math.pow(1 - y * 0.98, 0.75) : 1; p.setXYZ(i, p.getX(i) * f, y > 0 ? y * 1.7 : y * 0.6, p.getZ(i) * f); }
    const linguas = [['#e8431a', 0, 0, 0.95, 1.75], ['#e8431a', 0.62, 0.1, 0.5, 1.1], ['#e8431a', -0.6, 0.15, 0.52, 1.2], ['#e8431a', 0.1, 0.6, 0.5, 0.95], ['#ff7a1c', 0.05, 0.1, 0.74, 1.4], ['#ff7a1c', 0.5, 0.2, 0.34, 0.8], ['#ff7a1c', -0.48, 0.25, 0.36, 0.86], ['#ffb52e', 0, 0.22, 0.52, 1.05], ['#ffe27a', 0.02, 0.3, 0.32, 0.72], ['#fffbe0', 0.02, 0.36, 0.17, 0.42]];
    const chamas = linguas.map(([t, x, z, l, a], i) => {
      const m = new THREE.Mesh(gota, new THREE.MeshBasicMaterial({ color: cor(t), depthWrite: false })); m.renderOrder = 1 + i;
      m.position.set(x, 0.7, z); m.userData = { l, a }; g.add(m); return m;
    });
    const clarao = new THREE.Sprite(new THREE.SpriteMaterial({ map: brilhoTex, color: cor('#ff7a2a'), blending: THREE.AdditiveBlending, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false }));
    clarao.position.y = 1.4; clarao.scale.setScalar(11); clarao.renderOrder = 20; g.add(clarao);
    const luz = new THREE.PointLight(cor('#ff8a3c'), 1.6, 22, 1.6); luz.position.y = 3; g.add(luz);
    return { g, chamas, luz };
  }

  function criarSeta() {
    const t = pintar(256, 256, x => {
      x.fillStyle = '#fff6df'; x.beginPath();
      [[128, 40], [232, 140], [232, 214], [128, 114], [24, 214], [24, 140]].forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill();
    });
    const g = grupo(cena), geo = new THREE.PlaneGeometry(4.2, 4.2);
    const setas = [0, 1, 2, 3, 4].map(() => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = 0.05; g.add(m); return m;
    });
    return { g, setas, forca: 0 };
  }

  function criarPlateia() {
    const r = sorte(91), gente = [], pelos = ['#b9743f', '#8b8f9c', '#d6a56a', '#6f5a4b', '#c6b458', '#e9d6b8', '#a4553a'], roupas = ['#e8402f', '#ffc72e', '#2b9691', '#ff7ab8', '#fff1d6', '#3f8ff7', '#f2832b'];
    const por = (x, z) => gente.push({ x, z, giro: Math.atan2(x, z), e: 0.78 + r() * 0.4, f: r() * 9, v: 3 + r() * 4, p: Math.floor(r() * 7), c: Math.floor(r() * 7) });
    for (let i = 0; i < 26; i++) por(-15.5 + i * 1.24 + r() * 0.5, -15.9 - (i % 2) * 1.5 - r() * 0.5);
    for (let i = 0; i < 20; i++) for (const s of [-1, 1]) por(s * (16.2 + (i % 2) * 1.6 + r() * 0.5), -12 + i * 1.28 + r() * 0.4);
    for (let i = 0; i < 34; i++) por(-15.5 + (i % 12) * 2.7 + Math.floor(i / 12) * 1.1 + r() * 0.7, 18 + Math.floor(i / 12) * 2.5 + r() * 0.8);
    const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.9 });
    const chap = new Kit().add(cilindro(0.72, 0.8, 0.08, 22), '#ffffff', [0, 0, 0], [0, 0, 0], 1, 0).add(cilindro(0.32, 0.42, 0.4, 16), '#ffffff', [0, 0.2, 0], [0, 0, 0], 1, 0.1);
    const partes = [[almofada(1.15, 1.5, 0.95, 0.46, 14, 10), 0.75, g => roupas[g.c]], [new THREE.SphereGeometry(0.52, 10, 8), 1.72, g => pelos[g.p]], [chap.geo(), 2.06, g => (g.p % 3 ? PALHA : roupas[(g.c + 3) % 7])]];
    const ims = partes.map(([geo, y, tinta]) => {
      const im = new THREE.InstancedMesh(geo, mat(), gente.length); im.userData.y = y; im.castShadow = y < 1; im.frustumCulled = false;
      gente.forEach((g, i) => im.setColorAt(i, cor(tinta(g)))); cena.add(im); return im;
    });
    return { gente, ims };
  }

  // ---------- bolas ----------
  function criarBola() {
    const l = new Kit(), e = new Kit(), g = grupo(cena);
    l.add(esfera(K.raioBola, 24, 18), '#ff8412', [0, 0, 0], [0, 0, 0], 1, 0.08);
    l.add(cilindro(0.05, 0.07, 0.16, 6), '#6b4a22', [0, 0.58, 0]).bola('#4aa33b', [0.2, 0.62, 0], [0.24, 0.035, 0.12], [0, 0, 0.25]);
    l.bola('#c95e08', [0, -0.545, 0], [0.09, 0.03, 0.09]);
    for (let i = 0; i < 10; i++) { const a = i * 2.4, y = 0.38 - i * 0.085, q = Math.sqrt(1 - y * y * 3.3) * 0.548; l.bola('#ffab4a', [Math.cos(a) * q, y, Math.sin(a) * q], 0.035); }
    e.add(esfera(1, 16, 14), '#ffd02e', [0, 0.32, 0], [0, 0, 0], [0.38, 0.8, 0.38]);
    for (let y = 0; y < 7; y++) for (let i = 0; i < 9; i++) { const a = (i + (y % 2) / 2) / 9 * Math.PI * 2, h = -0.62 + y * 0.2, q = Math.sqrt(1 - h * h) * 0.38; e.bola('#ffe06a', [Math.cos(a) * q, 0.32 + h * 0.8, Math.sin(a) * q], 0.085); }
    for (const a of [0, 2.1, 4.2]) e.add(cone(0.3, 1.1, 8), '#5fb04a', [Math.cos(a) * 0.3, 0.02, Math.sin(a) * 0.3], [Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35], [1, 1, 0.55]);
    const laranja = l.malha(), espiga = e.malha();
    const q = new Kit().add(esfera(K.raioBola, 18, 14), '#e8330f', [0, 0, 0], [0, 0, 0], 1, 0.35);
    for (let i = 0; i < 16; i++) { const a = i * 2.4, y = 1 - (i + 0.5) / 8, w = Math.sqrt(1 - y * y); q.bola(i % 3 ? '#ff9a2a' : '#ffe06a', [Math.cos(a) * w * 0.44, y * 0.44, Math.sin(a) * w * 0.44], i % 3 ? 0.15 : 0.17); }
    const brasa = new THREE.Mesh(q.geo(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: brilhoTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    g.add(laranja, espiga, brasa, halo);
    return { g, laranja, espiga, brasa, halo, rastro: 0 };
  }

  // ---------- partículas ----------
  function criarParticulas() {
    const n = 260, im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshLambertMaterial({ emissive: 0x3a2a22 }), n);
    const lista = Array.from({ length: n }, () => ({ vida: 0 })), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) { im.setMatrixAt(i, zero); im.setColorAt(i, cor('#ffffff')); }
    im.frustumCulled = false; cena.add(im);
    return { im, lista, prox: 0 };
  }
  function soltar(n, x, y, z, op) {
    const { im, lista } = particulas;
    const o = { cores: ['#fff1d6'], forca: 5, sobe: 5, tam: 0.3, vida: 0.6, peso: 16, dx: 0, dz: 0, abre: 0.2, ...op };
    for (let i = 0; i < n; i++) {
      const j = particulas.prox; particulas.prox = (j + 1) % lista.length;
      const a = Math.random() * Math.PI * 2, f = o.forca * (0.3 + Math.random() * 0.7);
      lista[j] = { x: x + rnd(o.abre, -o.abre), y: y + rnd(o.abre, -o.abre), z: z + rnd(o.abre, -o.abre), vx: Math.cos(a) * f + o.dx, vz: Math.sin(a) * f + o.dz, vy: o.sobe * (0.4 + Math.random() * 0.8), tam: o.tam * (0.6 + Math.random() * 0.8), vida: o.vida * (0.7 + Math.random() * 0.6), total: o.vida, peso: o.peso, papel: o.papel, g: Math.random() * 6 };
      im.setColorAt(j, cor(o.cores[i % o.cores.length]));
    }
    im.instanceColor.needsUpdate = true;
  }

  function criarFolhas() {
    const s = new THREE.SphereGeometry(0.3, 8, 6); s.scale(1, 0.12, 0.5);
    const n = 34, im = new THREE.InstancedMesh(s, new THREE.MeshStandardMaterial({ roughness: 0.9 }), n), cs = ['#f2b23a', '#e8772e', '#d8452f', '#cfe3d2'];
    const l = Array.from({ length: n }, (_, i) => { im.setColorAt(i, cor(cs[i % 4])); return { x: rnd(15, -15), z: rnd(15, -15), y: rnd(3.2, 0.5), f: rnd(9), v: rnd(1.4, 0.8) }; });
    im.frustumCulled = false; cena.add(im);
    return { im, l, forca: 0 };
  }

  // ---------- montagem ----------
  async function iniciar(tela, op = {}) {
    canvas = tela; calmo = !!op.calmo;
    if (render) render.dispose(); // remontagem depois de o aparelho derrubar o contexto 3D
    bolas.clear(); reservaBolas = []; faixas = []; vista = null;
    render = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    render.outputEncoding = THREE.sRGBEncoding;
    MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0 });
    brilhoTex = pintar(64, 64, x => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
    texturas = await Promise.all(BICHOS.map(b => texturaDoBlender(BICHOS_3D[b.id].textura)));

    render.shadowMap.enabled = true; render.shadowMap.type = THREE.PCFSoftShadowMap;
    render.setClearColor(cor('#2a1220'), 1);
    cena = new THREE.Scene();
    cam = new THREE.PerspectiveCamera(30, 1, 1, 260);
    cena.add(new THREE.HemisphereLight(cor('#cfe3ff'), cor('#a8604a'), 0.52));
    // Refletor em cima da arena: o meio fica claro e a festa em volta cai na penumbra.
    sol = new THREE.SpotLight(cor('#ffe9c4'), 1.12, 0, 0.56, 0.75, 0);
    sol.position.set(-15, 38, 15); sol.castShadow = true;
    const S = sol.shadow; S.mapSize.set(2048, 2048); S.bias = -0.0004; S.normalBias = 0.03; S.camera.near = 18; S.camera.far = 80;
    cena.add(sol, sol.target);
    const contra = new THREE.DirectionalLight(cor('#6fc9de'), 0.3); contra.position.set(16, 14, -20); cena.add(contra);
    for (const x of [-19, 19]) { const l = new THREE.PointLight(cor('#ff9a4a'), 0.85, 26, 1.4); l.position.set(x, 7, -3); cena.add(l); }

    cenario(); varais();
    tambores = CANTOS.map((_, i) => criarTambor(i));
    feno = [0, 1, 2, 3].map(criarFeno);
    luzes = criarLuzes(); fogo = criarFogo(); seta = criarSeta(); plateia = criarPlateia(); folhas = criarFolhas(); particulas = criarParticulas();
    carros = BICHOS.map((_, i) => criarCarro(i));
    for (let i = 0; i < K.maxBolas + 2; i++) { const b = criarBola(); b.g.visible = false; reservaBolas.push(b); }
  }

  function montar(novaOrdem, novaArena) {
    ordem = novaOrdem.slice(); arena = novaArena;
    ordem.forEach((b, s) => {
      const c = carros[b]; c.lado = s; c.recuo = c.alegre = c.triste = 0; c.u = undefined;
      c.g.rotation.y = ROT[s]; faixas[s].material.color.copy(cor(BICHOS[b].cor));
      luzes.acesas[s] = -1; feno[s].g.visible = false; feno[s].caindo = false;
    });
    fogo.g.position.set(arena === 'fogueira' ? 0 : -19.5, 0, arena === 'fogueira' ? 0 : -14.5);
    for (const b of bolas.values()) { b.g.visible = false; reservaBolas.push(b); }
    bolas.clear();
  }

  function derrubarFeno(s, jaCaiu) {
    const f = feno[s]; f.g.visible = true; f.caindo = !jaCaiu;
    f.fardos.forEach((q, i) => { q.y = jaCaiu ? 0.78 : 10 + i * 0.4; q.v = 0; q.espera = jaCaiu ? 0 : [0.16, 0.08, 0, 0.08, 0.16][i]; q.m.position.y = q.y; });
  }

  // ---------- câmera: acha a distância em que a arena cabe no retângulo livre da tela ----------
  const PONTOS = [];
  for (const a of [-1, 1]) { PONTOS.push([a * 13, 0, 13], [a * 12.9, 0, -12.9], [a * 12.4, 2.6, -12.4], [a * 12.4, 2.6, 0]); }
  let vista = null, meta = null, sonda, W = 1, H = 1;
  function enquadrar(op) { // { x, y, w, h, elev, balanco, ja }
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1;
    aplicarTamanho();
    sonda = sonda || new THREE.PerspectiveCamera(30, 1, 1, 260);
    sonda.aspect = op.w / op.h; sonda.updateProjectionMatrix();
    const v = new THREE.Vector3(); let a = 15, b = 170, cx = 0, cy = 0;
    for (let i = 0; i < 26; i++) {
      const d = (a + b) / 2; posicionar(sonda, d, op.elev, 0); sonda.updateMatrixWorld();
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of PONTOS) { v.set(...p).project(sonda); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      if (x1 - x0 <= 2 && y1 - y0 <= 2) { b = d; cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; } else a = d;
    }
    meta = { d: b, elev: op.elev, fw: op.w, fh: op.h, ox: -op.x + cx * op.w / 2, oy: -op.y - cy * op.h / 2, bal: op.balanco || 0 };
    if (!vista || op.ja || calmo) vista = { ...meta };
  }
  function posicionar(c, d, elev, az) {
    c.position.set(Math.sin(az) * Math.cos(elev) * d, 0.5 + Math.sin(elev) * d, Math.cos(az) * Math.cos(elev) * d);
    c.lookAt(0, 0.5, 0);
  }
  function aplicarTamanho() {
    const max = [2, 1.5, 1][qualidade] || 1;
    render.setPixelRatio(Math.min(window.devicePixelRatio || 1, max));
    render.setSize(W, H, false);
  }
  function mirar(dt) {
    for (const k in meta) vista[k] = suave(vista[k], meta[k], 3.2, dt);
    posicionar(cam, vista.d, vista.elev, Math.sin(tempo * 0.16) * vista.bal);
    if (tremor > 0.01 && !calmo) {
      cam.position.x += rnd(1, -1) * tremor * 0.4; cam.position.y += rnd(1, -1) * tremor * 0.4;
    }
    tremor = suave(tremor, 0, 7, dt);
    cam.setViewOffset(vista.fw, vista.fh, vista.ox, vista.oy, W, H);
    cam.updateMatrixWorld();
    const f = 3.73 * vista.fh / H;
    for (const p of [cordoes, luzes.halo]) p.material.size = p.userData.tam * f;
  }

  const _v = new THREE.Vector3(), raio = new THREE.Raycaster(), solo = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function naTela(x, y, z) { _v.set(x, y, z).project(cam); return { x: (_v.x + 1) / 2 * W, y: (1 - _v.y) / 2 * H }; }
  function noChao(px, py) { // ponto da arena embaixo do dedo
    raio.setFromCamera({ x: px / W * 2 - 1, y: 1 - py / H * 2 }, cam);
    return raio.ray.intersectPlane(solo, _v) ? { x: _v.x, z: _v.z } : null;
  }
  function doCarrinho(lado, altura = 4.6) { const c = carros[ordem[lado]]; c.g.getWorldPosition(_v); const o = N[lado]; return naTela(_v.x + o[0] * 1.6, altura, _v.z + o[1] * 1.6); }

  // ---------- reações ao que acontece no jogo ----------
  const SUCO = ['#ff8412', '#ffb14a', '#ffd98a'], POEIRA = ['#e2b184', '#c98a5e'];
  function efeito(e) {
    const c = e.lado === undefined ? null : carros[ordem[e.lado]];
    switch (e.tipo) {
      case 'rebate':
        soltar(e.forte ? 12 : 4, e.x, 0.7, e.z, { cores: [BICHOS[ordem[e.lado]].cor, CREME], forca: e.forte ? 8 : 4, tam: e.forte ? 0.4 : 0.28, vida: 0.38 });
        c.batida = 1; if (e.forte) { tremor = Math.max(tremor, 0.35); c.alegre = Math.max(c.alegre, 0.35); } break;
      case 'tambor': { const t = tambores[e.canto]; t.batida = Math.min(1, e.forca / 12); soltar(4, e.x, 0.6, e.z, { cores: POEIRA, forca: 3, tam: 0.26, vida: 0.3 }); break; }
      case 'lance': { const t = tambores[e.canto]; t.coice = 1; t.batida = 1; const a = t.eixo.rotation.y, x = CANTOS[e.canto][0] - Math.sin(a) * 2.7, z = CANTOS[e.canto][1] - Math.cos(a) * 2.7; soltar(9, x, 2.4, z, { cores: ['#fff6e6', '#e6d7c4'], forca: 2.6, sobe: 2.5, tam: 0.5, vida: 0.5, peso: 2 }); break; }
      case 'gol':
        soltar(e.n > 1 ? 34 : 22, e.x, 0.8, e.z, { cores: e.n > 1 ? ['#ff4a1a', '#ffc83d', '#ff8412'] : SUCO, forca: 7, sobe: 8, tam: 0.46, vida: 0.62 });
        c.triste = 1.1; c.alegre = 0; tremor = Math.max(tremor, e.n > 1 ? 0.9 : 0.55); animo = 1;
        if (e.autor >= 0 && e.autor !== e.lado) carros[ordem[e.autor]].alegre = 1; break;
      case 'espiga': soltar(24, e.x, 1, e.z, { cores: ['#ffd02e', '#fff1a8', '#7fd06a'], forca: 5, sobe: 9, tam: 0.3, vida: 0.9 }); c.alegre = 1.2; break;
      case 'espigaPerdida': soltar(10, e.x, 0.8, e.z, { cores: ['#ffd02e', '#5fb04a'], forca: 4, tam: 0.25 }); break;
      case 'fogo': soltar(14, e.x, 0.9, e.z, { cores: ['#ff8a1f', '#ffc83d', '#ff4a1a'], forca: 5, sobe: 7, tam: 0.28, vida: 0.7 }); fogo.sopro = 1; break;
      case 'feno': soltar(5, e.x, 0.9, e.z, { cores: ['#f6d98a', '#e6b84f'], forca: 3, tam: 0.2 }); break;
      case 'choque': soltar(5, e.x, 0.8, e.z, { cores: SUCO, forca: 4, tam: 0.2, vida: 0.4 }); break;
      case 'fora': derrubarFeno(e.lado); c.triste = 2; tremor = 1; animo = 1; break;
      case 'fim': animo = 3; break;
    }
  }
  function confete() {
    const c = carros.find(q => q.lado === vencedorAtual); if (!c) return;
    c.g.getWorldPosition(_v);
    soltar(calmo ? 3 : 7, _v.x + rnd(4, -4), 6.5, _v.z + rnd(4, -4), { cores: ['#ffc72e', '#e8402f', '#fff1d6', '#2b9691', '#ff7ab8'], forca: 3, sobe: 3, tam: 0.34, vida: 1.7, peso: 5, papel: true, abre: 1 });
  }

  // ---------- quadro a quadro ----------
  let vencedorAtual = -1, relogioConfete = 0;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S3 = new THREE.Vector3(), eixoRola = new THREE.Vector3();

  function quadro(g, dt, op = {}) {
    tempo += dt;
    if (op.parado) dt = 0; // pausa: congela o jogo, mas continua desenhando
    vencedorAtual = g.acabou ? g.vencedor : -1;
    animo = suave(animo, 0, 1.2, dt);

    g.jogadores.forEach(p => animarCarro(g, p, dt));
    desenharBolas(g, dt);

    tambores.forEach((t, i) => {
      const l = g.lances.find(q => q.canto === i);
      if (l) t.giro = Math.atan2(-l.dx, -l.dz);
      let d = t.giro - t.eixo.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      t.eixo.rotation.y += d * (1 - Math.exp(-13 * dt));
      t.batida = suave(t.batida, 0, 9, dt); t.coice = suave(t.coice, 0, 9, dt);
      const enche = l ? 1 + 0.1 * Math.sin((1 - l.t / K.aviso) * Math.PI * 4) * (1 - l.t / K.aviso) : 1;
      t.cano.position.z = t.coice * 0.9; t.cano.scale.set(enche, enche, 1);
      t.corpo.scale.set(1 + t.batida * 0.05, 1 - t.batida * 0.12, 1 + t.batida * 0.05);
    });

    feno.forEach(f => {
      if (!f.caindo) return;
      let mexeu = false;
      for (const q of f.fardos) {
        if (q.espera > 0) { q.espera -= dt; mexeu = true; continue; }
        q.v -= 60 * dt; q.y += q.v * dt;
        if (q.y <= 0.78) { q.y = 0.78; if (q.v < -6) { q.v *= -0.22; q.m.getWorldPosition(_v); soltar(6, _v.x, 0.4, _v.z, { cores: ['#f6d98a', '#e2b184'], forca: 6, sobe: 3, tam: 0.3 }); } else q.v = 0; }
        if (q.v) mexeu = true;
        q.m.position.y = q.y;
      }
      f.caindo = mexeu;
    });

    g.jogadores.forEach(p => acender(p.lado, op.vitrine ? 10 : p.vidas));
    animarFogo(dt); animarVento(g, dt); animarPlateia(); animarParticulas(dt);
    if (vencedorAtual >= 0 && dt) { relogioConfete -= dt; if (relogioConfete <= 0) { relogioConfete = 0.09; confete(); } }
    mirar(op.parado ? 1 / 60 : Math.max(dt, 1 / 240));
    render.render(cena, cam);
  }

  function animarCarro(g, p, dt) {
    const c = carros[ordem[p.lado]], [nx, nz] = N[p.lado], [tx, tz] = T[p.lado], b = c.bicho;
    c.recuo = suave(c.recuo, p.fora ? 1 : 0, 5, dt);
    c.u = p.fora ? suave(c.u === undefined ? p.u : c.u, 0, 5, dt) : p.u;
    const d = K.carroD - p.avanco + c.recuo * 1.55;
    c.g.position.set(nx * d + tx * c.u, Math.sin(c.recuo * Math.PI) * 1.2, nz * d + tz * c.u);
    const v = p.fora ? 0 : p.v * SINAL[p.lado];
    c.tomba = suave(c.tomba, -v * 0.011, 12, dt);
    c.base.rotation.z = c.tomba;
    c.batida = suave(c.batida || 0, 0, 10, dt);
    c.base.rotation.x = -c.batida * 0.05 - p.avanco * 0.06;
    c.rodas.forEach(r => { r.rotation.z -= v * dt / 0.36; });

    const ganhou = g.acabou && g.vencedor === p.lado;
    if (ganhou) c.alegre = 1;
    c.alegre = Math.max(0, c.alegre - dt); c.triste = Math.max(0, c.triste - dt);
    const feliz = Math.min(1, c.alegre * 2.5), triste = Math.min(1, c.triste * 2) * (ganhou ? 0 : 1), desanimo = Math.max(triste, p.fora ? 0.55 : 0);

    // A cabeça acompanha a laranja mais próxima.
    let perto = null, menor = Infinity;
    for (const q of g.bolas) { const s = (q.x - c.g.position.x) ** 2 + (q.z - c.g.position.z) ** 2; if (s < menor) { menor = s; perto = q; } }
    let mira = 0;
    if (perto) {
      const x = perto.x - (c.g.position.x + nx * 1.6), z = perto.z - (c.g.position.z + nz * 1.6), a = ROT[p.lado];
      mira = lim(Math.atan2(-(x * Math.cos(a) - z * Math.sin(a)), -(x * Math.sin(a) + z * Math.cos(a))), -0.85, 0.85);
    }
    c.olhar = suave(c.olhar, mira * (1 - desanimo), 9, dt);
    const t = tempo + c.fase, pulo = feliz * Math.abs(Math.sin(t * 9));
    b.g.position.y = 0.7 + pulo * 0.75;
    b.corpo.scale.set(1 + Math.sin(t * 3) * 0.012, 1 - Math.sin(t * 3) * 0.02 - triste * 0.07, 1);
    b.corpo.rotation.x = -p.avanco * 0.22;
    b.cabeca.rotation.set(0.12 + desanimo * -0.4 + feliz * 0.1 - p.avanco * 0.12, c.olhar + Math.sin(t * 16) * triste * 0.28, -c.tomba * 1.6 + Math.sin(t * 2.2) * 0.03);
    b.cabeca.position.y = b.altura + Math.sin(t * 3 + 0.6) * 0.03 - desanimo * 0.12;
    b.pisca -= dt; if (b.pisca < -0.11) b.pisca = 1.6 + Math.random() * 3.2;
    const humor = feliz > 0.3 ? 1 : desanimo > 0.3 ? 2 : 0;
    b.cara(humor || b.pisca > 0 ? humor : 1, humor);
    b.bracos.forEach((q, i) => {
      const s = i ? 1 : -1;
      if (b.asa) q.rotation.set(0, 0, s * (0.06 + feliz * (1.7 + Math.sin(t * 22) * 0.6) + p.avanco * 0.6));
      else q.rotation.set(feliz * (1.7 + Math.sin(t * 14 + i) * 0.35) - desanimo * 0.35 + p.avanco * 0.15, 0, s * feliz * 0.35);
    });
  }

  function desenharBolas(g, dt) {
    for (const [id, b] of bolas) if (!g.bolas.some(q => q.id === id)) { b.g.visible = false; reservaBolas.push(b); bolas.delete(id); }
    for (const q of g.bolas) {
      let b = bolas.get(q.id);
      if (!b) { b = reservaBolas.pop() || criarBola(); bolas.set(q.id, b); b.g.visible = true; b.laranja.rotation.set(rnd(3), rnd(6), 0); b.giro = rnd(6); }
      const v = Math.hypot(q.vx, q.vz), voo = Math.max(0, 1 - q.idade / 0.32), milho = q.tipo === 'espiga', quente = q.brasa > 0;
      b.g.position.set(q.x, K.raioBola + voo * voo * 1.9, q.z);
      b.laranja.visible = !milho && !quente; b.espiga.visible = milho; b.brasa.visible = quente;
      b.halo.visible = milho || quente;
      if (v > 0.01) (quente ? b.brasa : b.laranja).quaternion.premultiply(Q.setFromAxisAngle(eixoRola.set(q.vz / v, 0, -q.vx / v), v * dt / K.raioBola));
      if (milho) { b.giro += dt * 5; b.espiga.rotation.set(0.25, b.giro, 0); b.espiga.position.y = 0.15 + Math.sin(tempo * 7) * 0.12; b.halo.material.color.copy(cor('#ffd447')); b.halo.scale.setScalar(3.6 + Math.sin(tempo * 8) * 0.4); }
      if (quente) { const f = 1 + Math.sin(tempo * 31 + q.id) * 0.06; b.brasa.scale.setScalar(f); b.halo.material.color.copy(cor('#ff6a1f')); b.halo.scale.setScalar(4.2 * f); }
      b.rastro -= dt;
      if (dt && b.rastro <= 0 && (quente || v > 17)) {
        b.rastro = 0.022;
        soltar(1, q.x, 0.65, q.z, quente ? { cores: [['#ff8a1f', '#ffc83d', '#ff4a1a'][Math.floor(rnd(3))]], forca: 0.8, sobe: 2.5, tam: 0.5, vida: 0.4, peso: -4 } : { cores: ['#ffd9a8'], forca: 0.4, sobe: 0.4, tam: 0.55, vida: 0.24, peso: 0 });
      }
    }
  }

  function animarFogo(dt) {
    fogo.sopro = suave(fogo.sopro || 0, 0, 4, dt);
    fogo.chamas.forEach((m, i) => {
      const { l, a } = m.userData, s = 1 + fogo.sopro * 0.35, o = Math.sin(tempo * (9 + i * 2.3) + i * 2) * 0.12;
      m.scale.set(l * (1 - o * 0.6) * s, a * (1 + o * 1.5) * s, l * (1 - o * 0.4) * s); m.rotation.z = Math.sin(tempo * 5 + i * 1.7) * 0.1 - m.position.x * 0.22;
    });
    fogo.luz.intensity = 1.5 + Math.sin(tempo * 13) * 0.16 + Math.sin(tempo * 29) * 0.1 + fogo.sopro;
  }

  function animarVento(g, dt) {
    const w = g.vento, sopra = g.arena === 'ventania' && w.fase === 'sopra', avisa = g.arena === 'ventania' && w.fase === 'avisa';
    folhas.forca = suave(folhas.forca, sopra ? 1 : avisa ? 0.35 : 0, 4, dt);
    seta.forca = suave(seta.forca, sopra ? 0.5 : avisa ? 0.55 + Math.sin(tempo * 13) * 0.25 : 0, 8, dt);
    seta.g.visible = seta.forca > 0.01;
    if (sopra || avisa) { seta.g.rotation.y = Math.atan2(-w.dx, -w.dz); folhas.dx = w.dx; folhas.dz = w.dz; }
    const anda = sopra && !calmo ? tempo * 1.7 % 1 : 0;
    seta.setas.forEach((m, i) => { const p = (i + anda) / 5; m.position.z = 7 - p * 14; m.material.opacity = seta.forca * Math.min(1, Math.min(p, 1 - p) * 5 + (sopra ? 0 : 0.35)); });
    folhas.im.visible = folhas.forca > 0.02;
    if (folhas.im.visible) {
      folhas.l.forEach((q, i) => {
        q.x += (folhas.dx || 0) * 17 * q.v * folhas.forca * dt; q.z += (folhas.dz || 0) * 17 * q.v * folhas.forca * dt;
        if (Math.abs(q.x) > 16) q.x = -Math.sign(q.x) * 15.8; if (Math.abs(q.z) > 16) q.z = -Math.sign(q.z) * 15.8;
        E.set(tempo * 4 * q.v + q.f, q.f + tempo * 3, tempo * 5 * q.v);
        folhas.im.setMatrixAt(i, M.compose(V.set(q.x, q.y + Math.sin(tempo * 5 + q.f) * 0.5, q.z), Q.setFromEuler(E), S3.setScalar(Math.min(1, folhas.forca * 1.4))));
      });
      folhas.im.instanceMatrix.needsUpdate = true;
    }
    // Bandeirinhas: balançam de leve, e muito mais na ventania.
    bandeiras.pts.forEach((q, i) => {
      E.set(Math.sin(tempo * (2 + folhas.forca * 7) + q.fase) * (0.16 + folhas.forca * 0.4) + folhas.forca * 0.5, q.giro, 0, 'YXZ');
      bandeiras.im.setMatrixAt(i, M.compose(q.p, Q.setFromEuler(E), S3.setScalar(1)));
    });
    E.order = 'XYZ';
    bandeiras.im.instanceMatrix.needsUpdate = true;
  }

  function animarPlateia() {
    const a = calmo ? 0.15 : 0.35 + animo * 0.9;
    for (const im of plateia.ims) {
      plateia.gente.forEach((q, i) => {
        const y = Math.abs(Math.sin(tempo * q.v + q.f)) * 0.42 * a;
        E.set(0, q.giro, Math.sin(tempo * q.v * 0.5 + q.f) * 0.09); // de frente para a arena
        im.setMatrixAt(i, M.compose(V.set(q.x, y + im.userData.y * q.e, q.z), Q.setFromEuler(E), S3.setScalar(q.e)));
      });
      im.instanceMatrix.needsUpdate = true;
    }
  }

  function animarParticulas(dt) {
    const { im, lista } = particulas;
    lista.forEach((q, i) => {
      if (q.vida <= 0) { if (!q.zerada) { im.setMatrixAt(i, M.makeScale(0, 0, 0)); q.zerada = true; } return; }
      q.vida -= dt; q.vy -= q.peso * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.papel) { q.vx *= 1 - 1.5 * dt; q.vz *= 1 - 1.5 * dt; q.vy = Math.max(q.vy, -3.5); }
      if (q.y < 0.1) { q.y = 0.1; q.vy *= -0.3; q.vx *= 0.6; q.vz *= 0.6; }
      const t = Math.max(0, Math.min(1, q.vida / q.total * 1.6)) * q.tam;
      E.set(tempo * 7 + q.g, tempo * 5 + q.g, 0);
      im.setMatrixAt(i, M.compose(V.set(q.x, q.y, q.z), Q.setFromEuler(E), S3.set(t, q.papel ? t * 0.15 : t, t)));
    });
    im.instanceMatrix.needsUpdate = true;
  }

  // Aparelho engasgando: baixa a resolução e, por fim, tira as sombras. Se baixar não adiantar
  // (ex.: 30 quadros fixos na economia de bateria), devolve a imagem e para de mexer.
  let mediaAntes = 0, decidido = false;
  function medir(ms) {
    if (decidido) return;
    lento += ms; medidos++;
    if (medidos < 90) return;
    const media = lento / medidos; lento = medidos = 0;
    if (mediaAntes && media > mediaAntes * 0.92) { qualidade--; decidido = true; }
    else if (media < 25) { mediaAntes = 0; return; }
    else if (qualidade === 3) { decidido = true; return; }
    else { mediaAntes = media; qualidade++; }
    aplicarTamanho(); sol.castShadow = qualidade < 3;
  }

  return { BICHOS, iniciar, montar, enquadrar, quadro, efeito, derrubarFeno, naTela, noChao, doCarrinho, medir, get qualidade() { return qualidade; }, get info() { return render.info; } };
})();
