// Regras do Arraial do Rebote: física, vidas, tambores, vento e computador.
// Nada de tela aqui, para dar para testar no Node (testes/regras.test.js).
//
// A arena é vista de cima, em x e z, com o centro em 0,0. Cada lado é medido por
//   d = distância do centro até aquele lado    u = posição ao longo do lado
// Lados: 0 embaixo, 1 direita, 2 em cima, 3 esquerda.
const Regras = (() => {
  const K = {
    vidas: 10,
    raioBola: 0.55,
    gol: 11.5,                 // passou daqui, entrou
    carroD: 9.6, meiaLargura: 1.9, meiaProf: 0.55, maxU: 5.8,
    velCarro: 15, acel: 120,
    alcance: 1.25, tempoIda: 0.08, tempoVolta: 0.17, recarga: 0.5,
    tamborC: 10.3, tamborR: 2.5,
    cerca: 8.9,                // face de dentro do feno que fecha um gol
    velBase: 10.5, velMax: 15, velChute: 25,
    maxBolas: 6, aviso: 0.55,
    fogueiraR: 1.7, brasa: 5,
    vidaEspiga: 12,
  };
  const N = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const T = [[1, 0], [0, 1], [1, 0], [0, 1]];
  const CANTOS = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [a * K.tamborC, b * K.tamborC]);

  const NIVEIS = [
    // Calibrados com jogadores simulados (testes/dificuldade.test.js).
    { erro: 2.5, reacao: 0.4, vel: 0.45, chute: 0.1 },
    { erro: 1.85, reacao: 0.29, vel: 0.59, chute: 0.22 },
    { erro: 1.5, reacao: 0.22, vel: 0.7, chute: 0.35 },
  ];

  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const velocidadeBase = t => Math.min(K.velMax, K.velBase + t * 0.045);
  const alvoDeBolas = t => Math.min(K.maxBolas, 2 + Math.floor(t / 13));

  // Quanto o carrinho está à frente do trilho, t segundos depois de começar o chute.
  const avancoDe = t => (t < 0 ? 0 : K.alcance * (t < K.tempoIda ? t / K.tempoIda : Math.max(0, 1 - (t - K.tempoIda) / K.tempoVolta)));

  function sorteador(s) {
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // previsao: o jogo online adianta o movimento no aparelho de cada pessoa com estas mesmas regras,
  // mas laranja nova, vento, gol, vida e o pensamento do computador só vêm do servidor. Sem sorteio.
  function criar({ arena = 'terreiro', humanos = [true, false, false, false], nivel = 1, semente = Date.now(), vitrine = false, previsao = false } = {}) {
    return {
      arena, nivel, vitrine, previsao, t: 0, sorte: previsao ? () => 0.5 : sorteador(semente | 0), proximoId: 1,
      jogadores: [0, 1, 2, 3].map(lado => ({
        lado, humano: !!humanos[lado], u: 0, v: 0, fator: 1,
        avanco: 0, vAvanco: 0, chuteT: -1,
        vidas: K.vidas, fora: false, lugar: 0, defesas: 0,
        entrada: { dir: 0, alvo: null, chute: false },
        ia: { pensa: 0, alvo: 0, erro: 0, mira: 0, foco: '', decidiu: '' },
      })),
      bolas: [], lances: [], proximoLance: 0.4, ultimoCanto: -1, proximaEspiga: 12,
      vento: { x: 0, z: 0, dx: 1, dz: 0, fase: 'calma', troca: 2.5 },
      acabou: false, vencedor: -1, eventos: [],
    };
  }

  function novaBola(g, { x, z, vx, vz, tipo = 'laranja' }) {
    const b = { id: g.proximoId++, tipo, x, z, vx, vz, brasa: 0, idade: 0, sozinha: 0, toques: 0, autor: -1, fim: false };
    g.bolas.push(b);
    return b;
  }

  function passo(g, dt) {
    g.t += dt;
    if (!g.acabou) lancar(g, dt);
    if (g.arena === 'ventania' && !g.previsao) ventar(g, dt);
    for (const p of g.jogadores) {
      if (p.fora) continue;
      p.fator = p.humano ? 1 : NIVEIS[g.nivel].vel;
      if (!p.humano && !g.previsao) pensar(g, p, dt);
      moverCarrinho(p, dt);
    }
    for (const b of g.bolas) if (!b.fim) moverBola(g, b, dt);
    baterEntreSi(g);
    if (g.bolas.some(b => b.fim)) g.bolas = g.bolas.filter(b => !b.fim);
  }

  // Os tambores miram, avisam por um instante e só então lançam.
  function lancar(g, dt) {
    for (const l of g.lances) {
      l.t -= dt;
      if (l.t > 0) continue;
      const [cx, cz] = CANTOS[l.canto], r = K.tamborR + K.raioBola + 0.02, v = velocidadeBase(g.t) * 0.95;
      novaBola(g, { x: cx + l.dx * r, z: cz + l.dz * r, vx: l.dx * v, vz: l.dz * v, tipo: l.tipo });
      g.eventos.push({ tipo: 'lance', canto: l.canto, item: l.tipo });
    }
    g.lances = g.lances.filter(l => l.t > 0);
    if (g.previsao) return;

    g.proximoLance -= dt;
    if (g.proximoLance > 0 || g.bolas.length + g.lances.length >= alvoDeBolas(g.t)) return;
    let canto = Math.floor(g.sorte() * 4);
    if (canto === g.ultimoCanto) canto = (canto + 1 + Math.floor(g.sorte() * 3)) % 4;
    g.ultimoCanto = canto;
    const [cx, cz] = CANTOS[canto], a = Math.atan2(-cz, -cx) + (g.sorte() - 0.5) * 1.05;
    let tipo = 'laranja';
    if (g.t >= g.proximaEspiga && !g.vitrine) {
      g.proximaEspiga = g.t + 13 + g.sorte() * 6;
      if (g.jogadores.some(p => !p.fora && p.vidas < K.vidas)) tipo = 'espiga';
    }
    g.lances.push({ canto, t: K.aviso, dx: Math.cos(a), dz: Math.sin(a), tipo });
    g.eventos.push({ tipo: 'mira', canto });
    g.proximoLance = 0.95;
  }

  // Calmaria, aviso com a nova direção, vento, calmaria de novo.
  function ventar(g, dt) {
    const w = g.vento;
    w.troca -= dt;
    if (w.troca > 0) return;
    if (w.fase === 'calma') {
      const a = g.sorte() * Math.PI * 2;
      w.dx = Math.cos(a); w.dz = Math.sin(a);
      w.fase = 'avisa'; w.troca = 1.1;
      g.eventos.push({ tipo: 'vento' });
    } else if (w.fase === 'avisa') {
      const f = 6 + g.sorte() * 3;
      w.x = w.dx * f; w.z = w.dz * f;
      w.fase = 'sopra'; w.troca = 4.5 + g.sorte() * 2;
    } else {
      w.x = w.z = 0;
      w.fase = 'calma'; w.troca = 1.8;
    }
  }

  function moverCarrinho(p, dt) {
    const e = p.entrada, max = K.velCarro * p.fator;
    let quer = e.dir * max;
    if (e.alvo !== null) {
      // Freia a tempo de parar no alvo, sem passar dele.
      const falta = lim(e.alvo, -K.maxU, K.maxU) - p.u, f = Math.abs(falta), a = K.acel * 0.7, k = 16, perto = a / (k * k);
      quer = Math.sign(falta) * Math.min(max * 1.1, f < perto ? k * f : Math.sqrt(2 * a * (f - perto / 2)));
    }
    p.v += lim(quer - p.v, -K.acel * dt, K.acel * dt);
    p.u += p.v * dt;
    if (Math.abs(p.u) >= K.maxU) { p.u = Math.sign(p.u) * K.maxU; p.v = 0; }

    if (p.chuteT < 0 && e.chute) p.chuteT = 0;
    const antes = p.avanco;
    if (p.chuteT >= 0) {
      p.chuteT += dt;
      p.avanco = avancoDe(p.chuteT);
      if (p.chuteT >= K.recarga) p.chuteT = -1;
    }
    p.vAvanco = (p.avanco - antes) / dt;
  }

  function moverBola(g, b, dt) {
    b.idade += dt; b.sozinha += dt;
    b.brasa = Math.max(0, b.brasa - dt);
    b.vx += g.vento.x * dt; b.vz += g.vento.z * dt;

    // Ninguém tocou faz tempo (quicando só no feno): puxa para um gol aberto.
    if (b.sozinha > 4) {
      let perto = null, maior = -Infinity;
      for (const p of g.jogadores) {
        if (p.fora) continue;
        const d = b.x * N[p.lado][0] + b.z * N[p.lado][1];
        if (d > maior) { maior = d; perto = p.lado; }
      }
      if (perto !== null) { b.vx += N[perto][0] * 14 * dt; b.vz += N[perto][1] * 14 * dt; }
    }

    // A velocidade volta aos poucos para a do momento.
    const v = Math.hypot(b.vx, b.vz) || 1e-6, base = velocidadeBase(g.t);
    const f = (v + (base - v) * (v > base ? 0.45 : 1.5) * dt) / v;
    b.vx *= f; b.vz *= f;
    b.x += b.vx * dt; b.z += b.vz * dt;

    let noTambor = false;
    CANTOS.forEach(([cx, cz], i) => {
      const forca = rebaterNoCirculo(g, b, cx, cz, K.tamborR);
      if (forca < 0) return;
      noTambor = true;
      if (forca > 2) g.eventos.push({ tipo: 'tambor', id: b.id, canto: i, forca, x: b.x, z: b.z });
    });
    if (g.arena === 'fogueira') {
      const forca = rebaterNoCirculo(g, b, 0, 0, K.fogueiraR);
      if (forca > 0) {
        if (b.tipo === 'laranja') b.brasa = K.brasa;
        g.eventos.push({ tipo: 'fogo', id: b.id, x: b.x, z: b.z });
      }
    }
    for (const p of g.jogadores) {
      if (p.fora) rebaterNaCerca(g, b, p.lado);
      else noLado(g, b, p, noTambor);
      if (b.fim) return;
    }
    if (b.tipo === 'espiga' && b.idade > K.vidaEspiga) { b.fim = true; g.eventos.push({ tipo: 'espigaPerdida', x: b.x, z: b.z }); }
  }

  // Devolve a força da batida, 0 se só encostou, -1 se não tocou.
  function rebaterNoCirculo(g, b, cx, cz, raio) {
    const dx = b.x - cx, dz = b.z - cz, dist = Math.hypot(dx, dz) || 1e-6, min = raio + K.raioBola;
    if (dist >= min) return -1;
    const nx = dx / dist, nz = dz / dist;
    b.x = cx + nx * min; b.z = cz + nz * min;
    const vn = b.vx * nx + b.vz * nz;
    if (vn >= 0) return 0;
    b.vx -= 2 * vn * nx; b.vz -= 2 * vn * nz;
    girar(b, (g.sorte() - 0.5) * 0.1);
    return -vn;
  }

  function girar(b, a) {
    const c = Math.cos(a), s = Math.sin(a), x = b.vx;
    b.vx = x * c - b.vz * s; b.vz = x * s + b.vz * c;
  }

  function rebaterNaCerca(g, b, lado) {
    const [nx, nz] = N[lado], d = b.x * nx + b.z * nz, max = K.cerca - K.raioBola;
    if (d <= max) return;
    b.x -= (d - max) * nx; b.z -= (d - max) * nz;
    const vn = b.vx * nx + b.vz * nz;
    if (vn <= 0) return;
    b.vx -= 2 * vn * nx; b.vz -= 2 * vn * nz;
    // Um tiquinho de acaso, para não ficar indo e voltando na mesma linha.
    girar(b, (g.sorte() - 0.5) * 0.4);
    const volta = b.vx * nx + b.vz * nz;
    if (volta > -1) { b.vx -= (volta + 1) * nx; b.vz -= (volta + 1) * nz; }
    g.eventos.push({ tipo: 'feno', id: b.id, lado, x: b.x, z: b.z });
  }

  function noLado(g, b, p, noTambor) {
    const [nx, nz] = N[p.lado], [tx, tz] = T[p.lado];
    let d = b.x * nx + b.z * nz, u = b.x * tx + b.z * tz;
    if (d < K.carroD - 4) return;
    if (d > K.gol) return entrou(g, b, p);

    // Carrinho: um retângulo de pontas redondas, na frente do gol.
    const cd = K.carroD - p.avanco, du = u - p.u, dd = d - cd;
    const qu = lim(du, -K.meiaLargura, K.meiaLargura), qd = lim(dd, -K.meiaProf, K.meiaProf);
    let eu = du - qu, ed = dd - qd, dist = Math.hypot(eu, ed);
    if (dist >= K.raioBola) return;
    if (dist < 1e-6) { eu = 0; ed = -1; dist = 1; }
    const mu = eu / dist, md = ed / dist;

    if (b.tipo === 'espiga') {
      b.fim = true;
      if (g.previsao) return;
      if (!g.vitrine && !g.acabou) p.vidas = Math.min(K.vidas, p.vidas + 1);
      g.eventos.push({ tipo: 'espiga', lado: p.lado, x: b.x, z: b.z });
      return;
    }

    u = p.u + qu + mu * K.raioBola; d = cd + qd + md * K.raioBola;
    let vu = b.vx * tx + b.vz * tz, vd = b.vx * nx + b.vz * nz;
    if (md < -0.3) {
      // Pegou de frente: o ponto do carrinho escolhe a direção, como numa raquete.
      const forte = p.chuteT >= 0 && p.chuteT < K.tempoIda + 0.07;
      const base = velocidadeBase(g.t), v = Math.hypot(vu, vd);
      const sai = forte ? Math.min(K.velChute, Math.max(v, base) * 1.65) : Math.max(base, v * 0.92);
      const a = lim(lim(du / K.meiaLargura, -1, 1) * 0.85 + (vu / (v || 1)) * 0.4 + (p.v / K.velCarro) * 0.2, -1.1, 1.1);
      vu = Math.sin(a) * sai; vd = -Math.cos(a) * sai;
      if (b.sozinha > 0.12 || b.autor !== p.lado) {
        p.defesas++; b.toques++;
        g.eventos.push({ tipo: 'rebate', id: b.id, lado: p.lado, forte, x: b.x, z: b.z });
      }
      b.autor = p.lado; b.sozinha = 0;
    } else {
      const vn = (vu - p.v) * mu + (vd + p.vAvanco) * md;
      if (vn < 0) { vu -= 2 * vn * mu; vd -= 2 * vn * md; }
      // Espremida entre o carrinho e o tambor: escapa para dentro da arena.
      if (noTambor) { vu = -Math.sign(du) * 3; vd = -velocidadeBase(g.t); d -= 0.08; }
    }
    b.x = u * tx + d * nx; b.z = u * tz + d * nz;
    b.vx = vu * tx + vd * nx; b.vz = vu * tz + vd * nz;
  }

  function entrou(g, b, p) {
    b.fim = true;
    if (g.acabou || g.previsao) return;
    if (b.tipo === 'espiga') { g.eventos.push({ tipo: 'espigaPerdida', x: b.x, z: b.z }); return; }
    const n = b.brasa > 0 ? 2 : 1;
    g.eventos.push({ tipo: 'gol', id: b.id, lado: p.lado, n, autor: b.autor, x: b.x, z: b.z });
    if (g.vitrine) return;
    p.vidas = Math.max(0, p.vidas - n);
    if (p.vidas === 0) eliminar(g, p);
  }

  function eliminar(g, p) {
    p.fora = true; p.v = 0; p.avanco = 0; p.chuteT = -1;
    const vivos = g.jogadores.filter(q => !q.fora);
    p.lugar = vivos.length + 1;
    // O feno cai em cima do que estiver naquele gol.
    const [nx, nz] = N[p.lado];
    for (const b of g.bolas) if (b.x * nx + b.z * nz > K.cerca - K.raioBola) b.fim = true;
    g.eventos.push({ tipo: 'fora', lado: p.lado });
    if (vivos.length > 1) return;
    vivos[0].lugar = 1;
    g.acabou = true; g.vencedor = vivos[0].lado;
    g.eventos.push({ tipo: 'fim', lado: g.vencedor });
  }

  function baterEntreSi(g) {
    const B = g.bolas, min = K.raioBola * 2;
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j];
      if (a.fim || b.fim) continue;
      const dx = b.x - a.x, dz = b.z - a.z, dist = Math.hypot(dx, dz);
      if (dist >= min || dist < 1e-6) continue;
      const nx = dx / dist, nz = dz / dist, sobra = (min - dist) / 2;
      a.x -= nx * sobra; a.z -= nz * sobra; b.x += nx * sobra; b.z += nz * sobra;
      const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (vn >= 0) continue;
      a.vx += vn * nx; a.vz += vn * nz; b.vx -= vn * nx; b.vz -= vn * nz;
      g.eventos.push({ tipo: 'choque', id: a.id, x: a.x + nx * min / 2, z: a.z + nz * min / 2 });
    }
  }

  // O computador vê a arena de tempos em tempos, mira onde a laranja vai chegar e erra um pouco.
  function pensar(g, p, dt) {
    const n = NIVEIS[g.nivel], ia = p.ia, [nx, nz] = N[p.lado], [tx, tz] = T[p.lado];
    const frente = K.carroD - K.meiaProf - K.raioBola;
    const ver = b => ({ d: b.x * nx + b.z * nz, u: b.x * tx + b.z * tz, vd: b.vx * nx + b.vz * nz, vu: b.vx * tx + b.vz * tz });
    p.entrada.chute = false;

    ia.pensa -= dt;
    if (ia.pensa <= 0) {
      ia.pensa = n.reacao * (0.7 + 0.6 * g.sorte());
      let foco = null, tempo = Infinity, onde = 0, soma = 0;
      for (const b of g.bolas) {
        const { d, u, vd, vu } = ver(b);
        soma += u;
        if (vd < 0.5) continue;
        const t = (frente - d) / vd;
        if (t < -0.08 || t >= tempo) continue;
        const chega = u + vu * t + (g.vento.x * tx + g.vento.z * tz) * t * t * 0.35;
        if (Math.abs(chega) > K.maxU + K.meiaLargura + 1) continue; // vai bater no tambor
        foco = b; tempo = t; onde = chega;
      }
      if (foco) {
        const chave = foco.id + ':' + foco.toques;
        if (ia.foco !== chave) {
          ia.foco = chave;
          ia.erro = (g.sorte() + g.sorte() + g.sorte() - 1.5) * 2 * n.erro;
          ia.mira = (g.sorte() - 0.5) * 2;
        }
        ia.alvo = onde + ia.erro + ia.mira;
      } else {
        ia.foco = '';
        ia.alvo = g.bolas.length ? lim(soma / g.bolas.length * 0.35, -2.5, 2.5) : 0;
      }
    }
    p.entrada.alvo = ia.alvo;

    for (const b of g.bolas) {
      if (b.tipo !== 'laranja') continue;
      const { d, u, vd } = ver(b), chave = b.id + ':' + b.toques;
      if (vd < 2 || d > frente || frente - d > 1.5 || Math.abs(u - p.u) > K.meiaLargura || ia.decidiu === chave) continue;
      ia.decidiu = chave;
      if (g.sorte() < n.chute) p.entrada.chute = true;
    }
  }

  return { K, N, T, CANTOS, NIVEIS, criar, novaBola, passo, avancoDe, velocidadeBase, alvoDeBolas };
})();
if (typeof module !== 'undefined') module.exports = Regras;
