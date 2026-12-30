"""Modela, pinta e exporta os quatro bichos do Arraial do Rebote no Blender (sem janela).

Uso (com o módulo bpy 5.2 instalado), um bicho por processo para aproveitar os núcleos:
    for b in capi tuca juba bolota; do python bichos.py --so=$b & done; wait
    python bichos.py --juntar
Gera: bichos.blend (para abrir e editar), ../docs/bichos.js (malhas + texturas do jogo) e previa/*.png
Opções: --rapido (rascunho), --sem-fotos

Medidas nas coordenadas do jogo: x = direita, y = para cima, frente do bicho = -z.
No Blender isso vira (-x, z, y), ou seja, o bicho olha para -Y, como de costume.
"""
import base64, io, json, math, os, sys
import bpy  # precisa vir antes: é ele que libera addon_utils, bmesh e mathutils
import addon_utils, bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector
from PIL import Image

AQUI = os.path.dirname(os.path.abspath(__file__))
RAPIDO, JUNTAR, SEM_FOTOS = ('--' + a in sys.argv for a in ('rapido', 'juntar', 'sem-fotos'))
SO = [a[5:] for a in sys.argv if a.startswith('--so=')]
OBRA = os.path.join(AQUI, 'obra')  # resultados parciais de cada bicho
C = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # jogo -> Blender
TEX = 1024 if RAPIDO else 2048

bpy.ops.wm.read_factory_settings(use_empty=True)
addon_utils.enable('cycles', default_set=False)
cena = bpy.context.scene
cena.render.engine = 'CYCLES'
cena.cycles.device = 'CPU'
cena.render.threads_mode = 'FIXED'
cena.render.threads = 2 if SO else os.cpu_count()
cena.world = bpy.data.worlds.new('mundo')
cena.world.light_settings.distance = 1.1

# ------------------------------------------------------------------ volumes


def _esfera(bm, M, u=24, v=16):
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1, matrix=C @ M)


def elip(c, r, rot=(0, 0, 0), u=28, v=18):
    bm = bmesh.new()
    r = (r, r, r) if isinstance(r, (int, float)) else r
    _esfera(bm, Matrix.Translation(c) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*r, 1)), u, v)
    return bm


def casco_de(esferas):
    """Fecho convexo de várias esferas (centro, raio): cápsulas, cones redondos, caixas macias."""
    bm = bmesh.new()
    for c, r in esferas:
        r = (r, r, r) if isinstance(r, (int, float)) else r
        _esfera(bm, Matrix.Translation(c) @ Matrix.Diagonal((*r, 1)), 16, 10)
    res = bmesh.ops.convex_hull(bm, input=bm.verts[:])
    soltos = [g for g in res['geom_interior'] + res['geom_unused'] if isinstance(g, bmesh.types.BMVert) and g.is_valid]
    bmesh.ops.delete(bm, geom=list(set(soltos)), context='VERTS')
    # Sobram faces das esferas originais por dentro do fecho.
    dentro = [f for f in bm.faces if any(not e.is_manifold for e in f.edges)]
    if dentro:
        bm2 = bmesh.new()
        for v in bm.verts:
            bm2.verts.new(v.co)
        bmesh.ops.convex_hull(bm2, input=bm2.verts[:])
        bmesh.ops.delete(bm2, geom=[v for v in bm2.verts if not v.link_faces], context='VERTS')
        bm.free()
        bm = bm2
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def capsula(a, b, ra, rb=None):
    return casco_de([(a, ra), (b, ra if rb is None else rb)])


def tubo(pontos, raios):
    raios = raios if isinstance(raios, (list, tuple)) else [raios] * len(pontos)
    return [capsula(pontos[i], pontos[i + 1], raios[i], raios[i + 1]) for i in range(len(pontos) - 1)]


def caixa_macia(c, h, r):
    x, y, z = (h[i] - r for i in range(3))
    return casco_de([((c[0] + a * x, c[1] + b * y, c[2] + d * z), r) for a in (-1, 1) for b in (-1, 1) for d in (-1, 1)])


def rosca(c, R, r, rot=(0, 0, 0), esc=(1, 1, 1), n=40, m=14):
    """Anel deitado (eixo y)."""
    bm = bmesh.new()
    M = C @ Matrix.Translation(c) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*esc, 1))
    v = [[bm.verts.new(M @ Vector(((R + r * math.cos(b)) * math.cos(a), r * math.sin(b), (R + r * math.cos(b)) * math.sin(a))))
          for b in (j / m * math.tau for j in range(m))] for a in (i / n * math.tau for i in range(n))]
    for i in range(n):
        for j in range(m):
            bm.faces.new((v[i][j], v[(i + 1) % n][j], v[(i + 1) % n][(j + 1) % m], v[i][(j + 1) % m]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def torno(perfil, c, rot=(0, 0, 0), esc=1.0, n=56, mexe=None):
    """Sólido de revolução a partir de um perfil fechado [(raio, altura)]."""
    bm = bmesh.new()
    M = C @ Matrix.Translation(c) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Scale(esc, 4)
    aneis = []
    for r, y in perfil:
        if r < 1e-6:
            aneis.append([bm.verts.new(M @ Vector((0, y + (mexe(0, 0) if mexe else 0), 0)))])
            continue
        linha = []
        for i in range(n):
            a = i / n * math.tau
            linha.append(bm.verts.new(M @ Vector((r * math.cos(a), y + (mexe(r, a) if mexe else 0), r * math.sin(a)))))
        aneis.append(linha)
    for A, B in zip(aneis, aneis[1:]):
        for i in range(n):
            j = (i + 1) % n
            if len(A) == 1:
                bm.faces.new((A[0], B[i], B[j]))
            elif len(B) == 1:
                bm.faces.new((A[i], B[0], A[j]))
            else:
                bm.faces.new((A[i], B[i], B[j], A[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


# ------------------------------------------------------------------ malhas


def objeto(bms, nome):
    me = bpy.data.meshes.new(nome)
    tudo = bmesh.new()
    for bm in bms if isinstance(bms, (list, tuple)) else [bms]:
        t = bpy.data.meshes.new('t')
        bm.to_mesh(t)
        bm.free()
        tudo.from_mesh(t)
        bpy.data.meshes.remove(t)
    tudo.to_mesh(me)
    tudo.free()
    ob = bpy.data.objects.new(nome, me)
    cena.collection.objects.link(ob)
    return ob


def sozinho(ob):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def aplicar(ob):
    sozinho(ob)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def alisar(ob):
    ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
    ob.data.update()


def fundir(bms, nome, voxel=0.04, liso=8, faces=900, deforma=None):
    """Une os volumes numa pele só, amacia as emendas e refaz a malha em quadrados regulares."""
    ob = objeto(bms, nome)
    m = ob.modifiers.new('r', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', voxel
    if liso:
        s = ob.modifiers.new('s', 'SMOOTH')
        s.iterations, s.factor = liso, 0.5
    aplicar(ob)
    if deforma:  # relevo fino: recebe posição e normal no jogo, devolve quanto empurrar
        me = ob.data
        n = len(me.vertices)
        co, no = np.empty(n * 3, 'f'), np.empty(n * 3, 'f')
        me.vertices.foreach_get('co', co)
        me.vertex_normals.foreach_get('vector', no)
        co, no = co.reshape(-1, 3), no.reshape(-1, 3)
        d = deforma(np.stack((-co[:, 0], co[:, 2], co[:, 1]), 1), np.stack((-no[:, 0], no[:, 2], no[:, 1]), 1))
        me.vertices.foreach_set('co', (co + no * d[:, None]).ravel())
        me.update()
    antes = len(ob.data.polygons)
    if faces and antes > faces:
        sozinho(ob)
        try:
            bpy.ops.object.quadriflow_remesh(mode='FACES', target_faces=faces, smooth_normals=False, seed=1)
        except RuntimeError:
            pass  # peças muito finas: fica com a malha fundida e reduz abaixo
        if len(ob.data.polygons) > faces * 1.8:
            d = ob.modifiers.new('d', 'DECIMATE')
            d.ratio = faces * 2 / max(1, len(ob.data.polygons) * 2)
            aplicar(ob)
    alisar(ob)
    return ob


# ------------------------------------------------------------------ pintura (numpy, por texel)


def rgb(h):
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], 'f') / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mist(a, b, t):
    return a + (b - a) * np.clip(t, 0, 1)[..., None]


def deg(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def chapado(cor, n):
    return np.repeat(rgb(cor)[None], n, 0)


def ruido(p, f, s=0):
    q = p * f + s * 17.3
    i = np.floor(q).astype(np.int64)
    t = q - i
    t = t * t * (3 - 2 * t)

    def h(a):
        k = (a[:, 0] * 374761393 + a[:, 1] * 668265263 + a[:, 2] * 2147483647 + s * 1274126177) & 0xFFFFFFFF
        k = ((k ^ (k >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((k ^ (k >> 16)) & 0xFFFF) / 65535.0
    r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (t[:, 0] if dx else 1 - t[:, 0]) * (t[:, 1] if dy else 1 - t[:, 1]) * (t[:, 2] if dz else 1 - t[:, 2])
                r = r + w * h(i + np.array([dx, dy, dz]))
    return r


def liso(cor, sombra=0.12):
    def f(p, n):
        c = chapado(cor, len(p))
        return c * (1 - sombra * (1 - n[:, 1:2]) / 2) * (0.97 + 0.06 * ruido(p, 5)[:, None])
    return f


def pelo(base, claro, escuro, risco=(5, 1.6, 5)):
    def f(p, n):
        r = ruido(p * np.array(risco), 3.2) * 0.6 + ruido(p * np.array(risco), 7, 3) * 0.4
        c = mist(chapado(base, len(p)), rgb(claro), deg(0.45, 0.85, r) * 0.55)
        c = mist(c, rgb(escuro), deg(0.55, 0.15, r) * 0.5)
        return mist(c, rgb(claro), deg(0.2, 1, n[:, 1]) * 0.3)
    return f


def volta(p, cx=0.0, cz=0.1):
    """Coordenadas de pano enrolado no corpo: ao redor, altura."""
    return np.arctan2(p[:, 0] - cx, -(p[:, 2] - cz)), p[:, 1]


def xadrez(c1, c2, c3, passo=0.34):
    a_, b_, c_ = rgb(c1), rgb(c2), rgb(c3)

    def f(p, n):
        a, y = volta(p)
        u = a * 0.9 / passo
        v = y / passo
        lu, lv = (np.abs((q % 1) - 0.5) < 0.25 for q in (u, v))
        c = np.repeat(a_[None], len(p), 0)
        c = mist(c, b_, (lu * 0.5 + lv * 0.5))
        for q in (u, v):
            c = mist(c, c_, (np.abs((q % 1) - 0.02) < 0.035) * 0.9)
        fio = 0.94 + 0.06 * np.sin(u * 60) * np.sin(v * 60)
        return c * fio[:, None]
    return f


def poa(cor, bola, passo=0.2, r=0.055):
    def f(p, n):
        a, y = volta(p)
        u, v = a * 0.62 / passo, y / passo
        u = u + (np.floor(v) % 2) * 0.5
        d = np.hypot((u % 1) - 0.5, (v % 1) - 0.5) * passo
        return mist(liso(cor)(p, n), rgb(bola), deg(r + 0.012, r - 0.008, d))
    return f


def palha(M, R):
    """Trançado de palha nas coordenadas do próprio chapéu."""
    inv = np.array(M.inverted())

    def f(p, n):
        q = np.c_[p, np.ones(len(p))] @ inv.T
        r, a, y = np.hypot(q[:, 0], q[:, 2]), np.arctan2(q[:, 2], q[:, 0]), q[:, 1]
        t = np.where(r > R * 0.52, r, y * 0.95 + 0.4)
        volta_ = np.floor(t / 0.075)
        anel = np.abs((t / 0.075) % 1 - 0.5) * 2
        tr = np.sin(a * 46 + volta_ * math.pi)
        c = mist(chapado('#f0cd76', len(p)), rgb('#c98f37'), deg(0.62, 1, anel) * 0.75)
        c = mist(c, rgb('#fff0bd'), deg(0.1, 1, tr) * (1 - anel) * 0.65)
        c = mist(c, rgb('#b87b2c'), deg(0.2, 1, -tr) * (1 - anel) * 0.35)
        return mist(c, rgb('#fff3cf'), ruido(p, 9, 5) * 0.18)
    return f


def olho_pintado(c, frente, cima, r, iris, olhar=(0, 0.08), pupila=0.64):
    """Branco, íris escura grande e dois brilhos, no plano do olho."""
    F = np.array(Vector(frente).normalized())
    L = np.cross(np.array(cima, 'f'), F)
    L /= np.linalg.norm(L)
    U = np.cross(F, L)

    def f(p, n):
        q = (p - np.array(c)) / r
        x, y = q @ L - olhar[0], q @ U - olhar[1]
        d = np.hypot(x, y)
        k = chapado('#fffdf6', len(p))
        k = mist(k, rgb('#d9cfc4'), deg(0.5, 1.05, np.hypot(q @ L, q @ U)) * 0.7)
        k = mist(k, rgb(iris), deg(pupila + 0.04, pupila - 0.04, d))
        k = mist(k, rgb('#140d10'), deg(pupila * 0.74 + 0.05, pupila * 0.74 - 0.05, d))
        k = mist(k, rgb(iris) * 1.7, deg(pupila * 0.9, pupila * 0.55, d) * deg(0.0, -0.5, y) * 0.55)
        k = mist(k, rgb('#ffffff'), deg(0.21, 0.15, np.hypot(x + 0.22, y - 0.27)))
        return mist(k, rgb('#ffffff'), deg(0.11, 0.06, np.hypot(x - 0.24, y + 0.2)) * 0.85)
    return f


# ------------------------------------------------------------------ peças em comum


class Bicho:
    def __init__(s, nome, cor):
        s.nome, s.cor, s.pecas, s.tintas, s.pivos = nome, cor, [], [], {}

    def add(s, parte, ob, tinta, uv=1.0):
        s.tintas.append(tinta)
        i = len(s.tintas)
        me = ob.data
        a = me.color_attributes.new('idpeca', 'FLOAT_COLOR', 'CORNER')
        a.data.foreach_set('color', np.tile(np.array([i / 64, 0, 0, 1], 'f'), len(me.loops)))
        e = me.attributes.new('escala_uv', 'FLOAT', 'FACE')
        e.data.foreach_set('value', np.full(len(me.polygons), uv, 'f'))
        s.pecas.append((parte, ob))


def chapeu(b, c, tomba, e, fita, aba=1.0, giro=0.0):
    rot = (tomba, 0, giro)
    M = Matrix.Translation(c) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Scale(e, 4)
    onda = lambda r, a: (0.075 * math.sin(2 * a + 0.6) + 0.03 * math.sin(5 * a)) * max(0, (r - 0.5) / 0.5) ** 1.5 - 0.07 * math.exp(-(r / 0.22) ** 2) * (1 + 0.0 * a)
    copa = [(0, 0.5), (0.16, 0.5), (0.3, 0.485), (0.4, 0.43), (0.455, 0.33), (0.49, 0.2), (0.515, 0.08), (0.56, 0.035)]
    borda = [(0.68, 0.03), (0.82, 0.045), (0.95 * aba, 0.075), (1.02 * aba, 0.1), (1.035 * aba, 0.08), (1.0 * aba, 0.045), (0.82, 0.0), (0.66, -0.02), (0.5, -0.02), (0, -0.02)]
    b.add('cabeca', acabar(objeto(torno(copa + borda, c, rot, e, 40, onda), 'chapeu')), palha(M, 1.0))
    # Fiapos soltos na aba.
    fiapos, r = [], np.random.default_rng(len(b.nome))
    for i in range(20):
        a = i / 20 * math.tau + r.uniform(-0.1, 0.1)
        R, t = 0.98 * aba, r.uniform(0.09, 0.2)
        p = M @ Vector((R * math.cos(a), 0.07 + onda(R, a), R * math.sin(a)))
        q = M @ Vector(((R + t) * math.cos(a + r.uniform(-0.12, 0.12)), 0.07 + onda(R, a) + r.uniform(-0.05, 0.08), (R + t) * math.sin(a)))
        fiapos.append(casco_simples(p, q, 0.022 * e, 0.008 * e))
    b.add('cabeca', acabar(objeto(fiapos, 'fiapos')), liso('#e9bd5c'), 0.5)
    faixa = [(0.5, 0.06), (0.545, 0.07), (0.54, 0.13), (0.52, 0.2), (0.49, 0.215), (0.46, 0.2)]
    b.add('cabeca', acabar(objeto(torno(faixa, c, rot, e, 32), 'fita')), fita)
    return M


def casco_simples(a, b, ra, rb):
    """Palitinho de 5 lados."""
    bm = bmesh.new()
    a, b = C @ Vector(a), C @ Vector(b)
    d = (b - a).normalized()
    l = d.orthogonal().normalized()
    k = d.cross(l)
    f = [[bm.verts.new(o + (l * math.cos(t) + k * math.sin(t)) * r) for t in (i / 5 * math.tau for i in range(5))] for o, r in ((a, ra), (b, rb))]
    for i in range(5):
        bm.faces.new((f[0][i], f[0][(i + 1) % 5], f[1][(i + 1) % 5], f[1][i]))
    bm.faces.new(f[0])
    bm.faces.new(f[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def acabar(ob):
    alisar(ob)
    return ob


def referencial(frente, cima=(0, 1, 0)):
    F = Vector(frente).normalized()
    L = Vector(cima).cross(F).normalized()
    return L, F.cross(L), F


def arco(c, frente, larg, alt, raio, sentido=1, n=8, fecha=0.0):
    """Risco curvo grudado no rosto: olho sorrindo, boca, sobrancelha."""
    L, U, F = referencial(frente)
    pts = []
    for i in range(n + 1):
        t = i / n * 2 - 1
        pts.append(Vector(c) + L * (t * larg) + U * (sentido * alt * (1 - t * t)) - F * (fecha * t * t))
    return tubo([tuple(p) for p in pts], [raio * (0.55 + 0.45 * math.cos((i / n * 2 - 1) * 1.3)) for i in range(n + 1)])


def palpebra(c, frente, r, corte, inclina, tinta_ob):
    """Calota que cobre a parte de cima do olho."""
    L, U, F = referencial(frente)
    bm = bmesh.new()
    n, m = 16, 7
    V = {}
    for i in range(n + 1):
        for j in range(m + 1):
            a, h = i / n * math.pi, corte + (1 - corte) * j / m
            q = math.sqrt(max(0, 1 - h * h))
            p = Vector(c) + (L * math.cos(a) * q + F * math.sin(a) * q * r[2] / r[0] + U * h) * r[0]
            p += U * (inclina * math.cos(a) * q * r[0] * (1 - j / m))
            V[i, j] = bm.verts.new(C @ p)
    for i in range(n):
        for j in range(m):
            bm.faces.new((V[i, j], V[i + 1, j], V[i + 1, j + 1], V[i, j + 1]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # A calota é aberta: garante o lado de fora para fora.
    bm.faces.ensure_lookup_table()
    f = max(bm.faces, key=lambda f: (f.calc_center_median() - C @ Vector(c)).length)
    if f.normal.dot(f.calc_center_median() - C @ Vector(c)) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return acabar(objeto(bm, tinta_ob))


def globo(c, R, r, larg, prof, folga=1.0):
    """Só a parte do olho que aparece para fora da cabeça."""
    bm = bmesh.new()
    _esfera(bm, Matrix.Translation(c) @ R @ Matrix.Diagonal((r * larg * folga, r * folga, r * prof * folga, 1)), 20, 14)
    F, o = C.to_3x3() @ R.to_3x3() @ Vector((0, 0, 1)), C @ Vector(c)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co - o).dot(F) < -0.35 * r * prof], context='VERTS')
    return acabar(objeto(bm, 'olho'))


def olhos(b, x, y, z, frente, r, iris, pele, sobr=None, corte=0.62, prof=0.55, larg=1.0):
    """Três jogos de olhos: normal (0), sorrindo (1) e triste (2)."""
    for s in (-1, 1):
        c, F = (s * x, y, z), (s * frente[0], frente[1], frente[2])
        L, U, Fv = referencial(F)
        R = Matrix((L, U, Fv)).transposed().to_4x4()
        fora = 1 if L.x * s > 0 else -1  # lado de fora do rosto, no eixo L
        for jogo in (0, 2):
            olhar = (-fora * 0.1, 0.06) if jogo == 0 else (-fora * 0.05, -0.2)
            b.add(f'olhos{jogo}', globo(c, R, r, larg, prof), olho_pintado(c, F, (0, 1, 0), r, iris, olhar), 2.3)
            ct, inc = (corte, 0.0) if jogo == 0 else (min(corte, 0.42), -fora * 0.3)
            b.add(f'olhos{jogo}', palpebra(c, F, (r * 1.1 * larg, 0, r * 1.12 * prof), ct, inc, 'palpebra'), pele)
        b.add('olhos1', globo(c, R, r, larg, prof, 1.05), pele)
        arco_olho = [tuple(Vector(c) + (L * (math.sin(t) * larg) + Fv * (math.cos(t) * prof)) * r * 1.07 + U * (r * (0.3 * math.cos(t * 1.25) - 0.12))) for t in (i / 7 * 2.1 - 1.05 for i in range(8))]
        b.add('olhos1', fundir(tubo(arco_olho, [r * f for f in (0.05, 0.1, 0.13, 0.14, 0.14, 0.13, 0.1, 0.05)]), 'riso', 0.016, 1, 90), liso('#1b1216', 0))
        if sobr:
            tinta, grossa, alta = sobr
            for jogo, sobe, inc in ((0, 1.36, -0.1), (1, 1.6, -0.1), (2, 1.5, -0.62)):  # triste: ponta de dentro sobe
                a = Vector(c) + U * (r * sobe * alta) + Fv * (r * prof * 0.5)
                p = [tuple(a + L * (t * r * 0.85) + U * ((0.18 * (1 - t * t) + inc * t * fora) * r)) for t in (-1, -0.4, 0.3, 1)]
                b.add(f'olhos{jogo}', fundir(tubo(p, [grossa * 0.6, grossa, grossa, grossa * 0.55]), 'sobrancelha', 0.02, 4, 170 if grossa > 0.08 else 70), tinta)


def boca(b, c, frente, larg, tinta='#3a1a1c', aberta=1.0, dentes=True, riso=1.05):
    F = Vector(frente).normalized()
    L, U, _ = referencial(frente)
    b.add('boca0', fundir(arco(c, frente, larg, larg * 0.34, 0.03, -1, 8, larg * 0.25), 'boca', 0.014, 1, 70), liso(tinta, 0))
    b.add('boca2', fundir(arco(Vector(c) - U * larg * 0.25, frente, larg * 0.8, larg * 0.42, 0.032, 1, 8, larg * 0.2), 'boca', 0.014, 1, 70), liso(tinta, 0))
    # Boca aberta: meia-lua escura com a língua.
    bm, n, g = bmesh.new(), 22, larg * riso
    frente_, tras = [], []
    borda = [(math.cos(a) * g, math.sin(a) * g * 0.95 * aberta) for a in (math.pi + i / n * math.pi for i in range(n + 1))]
    borda += [(g * (1 - 2 * i / 10), g * 0.1 * math.sin(i / 10 * math.pi)) for i in range(1, 10)]
    o = Vector(c) + F * 0.035 + U * g * 0.12
    curva = lambda x: F * (-0.45 * x * x / g)
    meio = bm.verts.new(C @ (o - U * g * 0.35 + F * 0.012))
    anel = [bm.verts.new(C @ (o + L * x + U * y + curva(x))) for x, y in borda]
    fundo = [bm.verts.new(C @ (o + L * x * 1.03 + U * y * 1.03 + curva(x) - F * 0.16)) for x, y in borda]
    for i in range(len(anel)):
        j = (i + 1) % len(anel)
        bm.faces.new((meio, anel[i], anel[j]))
        bm.faces.new((anel[i], fundo[i], fundo[j], anel[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    if sum(f.normal.dot((C.to_3x3() @ F)) for f in meio.link_faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    ln, un, on = np.array(L), np.array(U), np.array(o)

    def dentro(p, n):
        q = p - on
        x, y = q @ ln / g, q @ un / g
        k = mist(chapado('#5a1620', len(p)), rgb('#2c0b12'), deg(-0.3, 0.1, y))
        k = mist(k, rgb('#f0707a'), deg(0.62, 0.52, np.hypot(x, (y + 0.95 * aberta) * 1.05)))
        return mist(k, rgb('#fffaf0'), deg(-0.2, -0.15, y) * deg(0.8, 0.74, np.abs(x)) * dentes)
    b.add('boca1', acabar(objeto(bm, 'boca')), dentro, 1.6)


def lenco(b, y, z, R, r, tinta, bico=True, esc=(1, 1, 1), tomba=0.12, parte='corpo'):
    vols = [rosca((0, y, z), R, r, (tomba, 0, 0), esc)]
    f = z - R * esc[2]
    vols += [elip((0, y - 0.16, f - 0.05), (0.15, 0.13, 0.12))]
    if bico:
        for s in (-1, 1):
            vols.append(casco_de([((s * 0.05, y - 0.18, f - 0.05), 0.075), ((s * 0.3, y - 0.47, f - 0.1), 0.062), ((s * 0.13, y - 0.55, f - 0.13), 0.062)]))
    b.add(parte, fundir(vols, 'lenco', 0.026, 5, 460), tinta)


def bracos(b, ombro, mao, r, tinta, tinta_mao=None, manga=None):
    for i, s in enumerate((-1, 1)):
        o, m = (s * ombro[0], *ombro[1:]), (s * mao[0], *mao[1:])
        cot = (s * (max(ombro[0], mao[0]) + 0.12), (ombro[1] + mao[1]) / 2 - 0.16, (ombro[2] + mao[2]) / 2 + 0.05)
        vols = tubo([o, cot, m], [r * 1.1, r, r * 0.92]) + [elip(m, (r * 1.18, r * 1.05, r * 1.25)), elip((m[0] - s * 0.12, m[1] + 0.1, m[2] + 0.04), (r * 0.55, r * 0.6, r * 0.55))]
        b.pivos[f'braco{i}'] = o
        b.add(f'braco{i}', fundir(vols, 'braco', 0.03, 5, 230), tinta)
        if manga:
            t = Vector(o).lerp(Vector(cot), 0.8)
            b.add(f'braco{i}', fundir(tubo([o, tuple(t)], [r * 1.42, r * 1.38]), 'manga', 0.03, 4, 150), manga)


# ------------------------------------------------------------------ os quatro bichos


def capi():
    b = Bicho('capi', '#e8402f')
    fur = pelo('#a8683a', '#cf9159', '#7c4726')
    vols = [elip((0, 0.98, 0.1), (0.84, 0.8, 0.78)), elip((0, 0.56, 0.12), (0.92, 0.54, 0.84)), elip((0, 1.5, 0), (0.52, 0.34, 0.5))]
    for s in (-1, 1):
        vols += [capsula((s * 0.44, 0.42, -0.1), (s * 0.48, 0.17, -0.46), 0.3, 0.19), elip((s * 0.49, 0.12, -0.6), (0.25, 0.14, 0.34))]
    pano = xadrez('#e23a2c', '#8f1d1f', '#ffe7b8')

    def corpo(p, n):
        c = fur(p, n)
        c = mist(c, rgb('#dcab74'), deg(0.55, 0.2, np.abs(p[:, 0])) * deg(-0.3, -0.6, p[:, 2]) * deg(0.7, 0.4, p[:, 1]))
        camisa = pano(p, n)
        # Remendo costurado nas costas e abertura da camisa na frente.
        for cx, cy, atras, t in ((0.3, 1.05, 1, '#ffc72e'), (-0.42, 0.78, -1, '#2b9691')):
            u, v = np.abs(p[:, 0] - cx), np.abs(p[:, 1] - cy)
            m = np.maximum(u, v)
            lado = p[:, 2] * atras > 0
            camisa = mist(camisa, rgb(t), deg(0.2, 0.185, m) * lado)
            ponto = (np.abs(m - 0.155) < 0.014) & ((np.where(u > v, p[:, 1], p[:, 0]) * 14 % 1) < 0.55)
            camisa = mist(camisa, rgb('#fff6e0'), ponto * lado * 1.0)
        camisa = mist(camisa, rgb('#5d1216'), (np.abs(np.abs(p[:, 0]) - 0.09) < 0.012) * (p[:, 2] < 0) * 0.8)
        barra = 0.56 + 0.02 * np.sin(np.arctan2(p[:, 0], p[:, 2]) * 7)
        camisa = mist(camisa, rgb('#6f1619'), deg(0.05, 0.03, np.abs(p[:, 1] - barra - 0.035)) * 0.7)
        perna = (p[:, 2] < -0.52) & (p[:, 1] < 0.6)
        return mist(c, camisa, deg(barra - 0.012, barra + 0.012, p[:, 1]) * ~perna)
    b.add('corpo', fundir(vols, 'corpo', 0.045, 9, 1000), corpo)
    b.add('corpo', fundir([elip((0, y, z), 0.075) for y, z in ((1.12, -0.7), (0.9, -0.77), (0.69, -0.79))], 'botoes', 0.02, 1, 70), liso('#ffe7b8'))
    lenco(b, 1.5, 0.0, 0.56, 0.14, poa('#ffc72e', '#fff6df'))

    b.pivos['cabeca'] = (0, 1.52, 0.05)
    v = [caixa_macia((0, 2.16, 0.02), (0.63, 0.52, 0.6), 0.44), caixa_macia((0, 1.94, -0.72), (0.5, 0.4, 0.46), 0.31)]
    for s in (-1, 1):
        v += [elip((s * 0.42, 1.84, -0.34), (0.3, 0.3, 0.36)), elip((s * 0.52, 2.66, 0.22), (0.2, 0.24, 0.12), (0, 0, s * -0.3)), elip((s * 0.24, 1.82, -1.0), (0.26, 0.24, 0.24))]

    def cara(p, n):
        c = fur(p, n)
        c = mist(c, rgb('#8a5230'), deg(-0.55, -0.95, p[:, 2]) * deg(1.85, 2.15, p[:, 1]) * 0.85)
        c = mist(c, rgb('#dba873'), deg(1.95, 1.68, p[:, 1]) * deg(-0.2, -0.6, p[:, 2]) * 0.8)
        for s in (-1, 1):
            d = np.linalg.norm((p - np.array([s * 0.53, 2.68, 0.12])) / np.array([0.14, 0.17, 0.1]), axis=1)
            c = mist(c, rgb('#e59a80'), deg(1.05, 0.7, d) * (n[:, 2] < 0))
            d = np.linalg.norm((p - np.array([s * 0.56, 1.98, -0.62])) / np.array([0.2, 0.13, 0.17]), axis=1)
            c = mist(c, rgb('#f0806a'), deg(1.1, 0.4, d) * 0.6)
        return c
    b.add('cabeca', fundir(v, 'cabeca', 0.045, 8, 1100), cara)

    def nariz(p, n):
        c = liso('#3d2520')(p, n)
        for s in (-1, 1):
            c = mist(c, rgb('#120808'), deg(1.1, 0.8, np.linalg.norm((p[:, :2] - np.array([s * 0.13, 2.17])) / np.array([0.07, 0.05]), axis=1)))
        return mist(c, rgb('#8d6257'), deg(2.22, 2.3, p[:, 1]) * 0.8)
    b.add('cabeca', fundir([caixa_macia((0, 2.18, -1.12), (0.31, 0.15, 0.12), 0.11)], 'nariz', 0.025, 3, 130), nariz)
    b.add('cabeca', fundir([caixa_macia((s * 0.075, 1.62, -1.16), (0.072, 0.11, 0.045), 0.035) for s in (-1, 1)], 'dentes', 0.016, 1, 80), liso('#fffaf0', 0.05))
    olhos(b, 0.47, 2.42, -0.46, (0.42, 0.42, -0.8), 0.235, '#4a2412', fur, (liso('#5b3220'), 0.055, 1.0), corte=0.4)
    boca(b, (0, 1.75, -1.17), (0, -0.12, -1), 0.24, dentes=False, riso=1.4, aberta=1.15)
    chapeu(b, (0, 2.62, 0.3), 0.42, 0.92, liso('#e23a2c'))
    bracos(b, (0.74, 1.14, -0.04), (0.5, 0.86, -0.9), 0.19, fur, manga=pano)
    return b


def tuca():
    b = Bicho('tuca', '#ffc72e')
    pena = pelo('#232838', '#46506d', '#12141d', (3, 1.2, 3))
    v = [elip((0, 0.98, 0.08), (0.84, 0.9, 0.8)), elip((0, 0.62, 0.14), (0.8, 0.52, 0.76)), elip((0, 1.6, 0.0), (0.5, 0.4, 0.48))]
    v += [casco_de([((0, 0.55, 0.7), (0.4, 0.14, 0.2)), ((-0.26, 0.3, 1.62), 0.075), ((0.26, 0.3, 1.62), 0.075)])]

    def corpo(p, n):
        c = pena(p, n)
        borda = 0.02 * np.sin(np.arctan2(p[:, 0], p[:, 1] - 1.1) * 13)
        d = np.linalg.norm((p[:, :2] - np.array([0, 1.22])) / np.array([0.6, 0.62]), axis=1) + borda
        papo = mist(chapado('#fff4da', len(p)), rgb('#ffcf5e'), deg(1.0, 1.55, p[:, 1]))
        c = mist(c, papo, deg(1.02, 0.94, d) * (p[:, 2] < 0))
        d2 = np.linalg.norm((p[:, :2] - np.array([0, 0.5])) / np.array([0.5, 0.2]), axis=1) + borda
        c = mist(c, rgb('#e23a2c'), deg(1.02, 0.92, d2) * (p[:, 2] < -0.2))
        c = mist(c, rgb('#e23a2c'), deg(0.5, 0.3, np.abs(p[:, 0])) * deg(0.66, 0.74, p[:, 2]) * deg(1.02, 0.92, p[:, 2]))
        ponta = (p[:, 2] > 1.35)
        return mist(c, rgb('#fff4da'), deg(1.5, 1.56, p[:, 2]) * ponta)
    b.add('corpo', fundir(v, 'corpo', 0.045, 7, 1000), corpo)
    pe = []
    for s in (-1, 1):
        pe += [capsula((s * 0.36, 0.3, -0.28), (s * 0.38, 0.1, -0.42), 0.12, 0.1)]
        pe += [capsula((s * 0.38, 0.09, -0.4), (s * 0.38 + d, 0.08, -0.78 + abs(d) * 0.35), 0.1, 0.075) for d in (-0.2, 0, 0.2)]
    b.add('corpo', fundir(pe, 'pes', 0.03, 3, 360), liso('#f08a24'))
    lenco(b, 1.62, -0.02, 0.52, 0.13, poa('#ffc72e', '#d0421f'))

    b.pivos['cabeca'] = (0, 1.66, 0.03)
    v = [elip((0, 2.18, 0.0), (0.7, 0.64, 0.68)), elip((0, 1.86, -0.05), (0.52, 0.36, 0.5))]
    for i, (x, h) in enumerate(((-0.1, 0.2), (0, 0.3), (0.1, 0.2))):
        v.append(capsula((x, 2.7, 0.3), (x * 1.8, 2.72 + h, 0.55 + h * 0.4), 0.085, 0.03))

    def cara(p, n):
        c = pena(p, n)
        d = np.linalg.norm((p[:, :2] - np.array([0, 1.98])) / np.array([0.56, 0.5]), axis=1) + 0.02 * np.sin(p[:, 1] * 40)
        c = mist(c, mist(chapado('#fff4da', len(p)), rgb('#ffcf5e'), deg(2.0, 1.65, p[:, 1])), deg(1.02, 0.95, d) * (p[:, 2] < -0.12))
        for s in (-1, 1):
            d = np.linalg.norm((p - np.array([s * 0.44, 2.36, -0.44])) / np.array([0.34, 0.33, 0.36]), axis=1)
            c = mist(c, mist(chapado('#1f9fc0', len(p)), rgb('#7ddbe6'), deg(0.95, 0.75, d)), deg(1.02, 0.95, d))
        return c
    b.add('cabeca', fundir(v, 'cabeca', 0.042, 6, 950), cara)

    def bico(p, n):
        c = mist(chapado('#ff8a1c', len(p)), rgb('#ffd23c'), deg(2.12, 2.42, p[:, 1]))
        c = mist(c, rgb('#ff5a1f'), deg(2.16, 1.98, p[:, 1]) * 0.75)
        c = mist(c, rgb('#ffe88a'), deg(2.42, 2.5, p[:, 1]) * deg(0.16, 0.05, np.abs(p[:, 0])) * 0.8)
        t = deg(-1.5, -1.58, p[:, 2] - (p[:, 1] - 2.1) * 0.35)
        c = mist(c, rgb('#1a1620'), t)
        risco = (np.abs((p[:, 2] * 7) % 1 - 0.5) < 0.07) * deg(2.14, 2.05, p[:, 1]) * (p[:, 2] > -1.45)
        c = mist(c, rgb('#c23d12'), risco * 0.55)
        return mist(c, rgb('#1a1620'), deg(-0.56, -0.5, p[:, 2]))
    cima = tubo([(0, 2.16, -0.5), (0, 2.2, -0.85), (0, 2.16, -1.2), (0, 2.05, -1.5), (0, 1.9, -1.72)], [0.36, 0.34, 0.29, 0.2, 0.09])
    ob = fundir(cima, 'bico', 0.032, 6, 480)
    b.add('cabeca', ob, bico)
    baixo = lambda q: fundir(tubo([(0, 1.92, -0.52), (0, 1.9 - q * 0.35, -0.9), (0, 1.88 - q * 0.8, -1.22), (0, 1.86 - q * 1.05, -1.42)], [0.24, 0.2, 0.14, 0.07]), 'bico', 0.028, 5, 220)
    bic2 = liso('#f0641c')
    b.add('boca0', baixo(0), bic2)
    b.add('boca2', baixo(0.07), bic2)
    b.add('boca1', baixo(0.42), bic2)
    b.add('boca1', fundir(tubo([(0, 1.96, -0.6), (0, 1.9, -0.9), (0, 1.8, -1.12)], [0.15, 0.13, 0.08]), 'lingua', 0.028, 3, 150), liso('#f0707a'))
    olhos(b, 0.44, 2.4, -0.47, (0.5, 0.36, -0.78), 0.21, '#1f1410', liso('#1f9fc0'), None, corte=0.58)
    M = chapeu(b, (0, 2.66, 0.26), 0.44, 0.88, liso('#ffc72e'))
    # Flor de papel no chapéu.
    f = M @ Vector((-0.42, 0.2, -0.36))
    d = Vector((-0.55, 0.45, -0.7)).normalized()
    L, U, _ = referencial(d)
    petalas = [elip(tuple(f + d * 0.05 + (L * math.cos(a) + U * math.sin(a)) * 0.13), 0.095) for a in (i / 5 * math.tau for i in range(5))]
    b.add('cabeca', fundir(petalas, 'flor', 0.022, 2, 200), liso('#e8402f'))
    b.add('cabeca', fundir([elip(tuple(f + d * 0.13), 0.075)], 'miolo', 0.02, 1, 60), liso('#fff1b8'))

    def asa(p, n):
        c = pena(p, n)
        return mist(c, rgb('#5a6790'), (np.abs((np.abs(p[:, 0]) * 2 + p[:, 1] * 5.2) % 1 - 0.5) < 0.09) * deg(0.95, 0.7, p[:, 1]) * 0.8)
    for i, s in enumerate((-1, 1)):
        o = (s * 0.74, 1.3, 0.04)
        vols = [casco_de([(o, 0.17), ((s * 0.98, 0.95, 0.1), (0.13, 0.3, 0.32)), ((s * 0.96, 0.72, 0.12), (0.1, 0.18, 0.3))])]
        vols += [capsula((s * 0.98, 0.8, 0.0 + k * 0.17), (s * (1.02 + 0.03 * k), 0.36 + abs(k - 0.5) * 0.08, 0.02 + k * 0.24), 0.115, 0.075) for k in (-1, 0, 1, 2)]
        b.pivos[f'braco{i}'] = o
        b.add(f'braco{i}', fundir(vols, 'asa', 0.03, 4, 380), asa)
    return b


def juba():
    b = Bicho('juba', '#3f8ff7')
    CEN = np.array([0, 0.98, 0.3])
    RAI = np.array([1.06, 1.08, 0.98])
    dirs = [(0, 0.12, 1)]
    dirs += [(math.cos(a) * 0.78, math.sin(a) * 0.86, 0.72) for a in (i / 6 * math.tau + math.pi / 6 for i in range(6))]
    dirs += [(math.cos(a), math.sin(a), 0.02) for a in (i / 12 * math.tau for i in range(12))]
    D = np.array([np.array(d) / np.linalg.norm(d) for d in dirs])

    def placas(p):
        q = (p - CEN) / RAI
        q /= np.linalg.norm(q, axis=1, keepdims=True) + 1e-9
        a = np.arccos(np.clip(q @ D.T, -1, 1))
        i = np.argsort(a, 1)[:, :2]
        d1, d2 = np.take_along_axis(a, i[:, :1], 1)[:, 0], np.take_along_axis(a, i[:, 1:], 1)[:, 0]
        return d1, d2 - d1, i[:, 0]
    relevo = lambda p, n: (deg(0.0, 0.16, placas(p)[1]) * 0.075 + deg(0.3, 0.05, placas(p)[0]) * 0.03) * (p[:, 2] > 0.22)

    def casco(p, n):
        d, borda, qual = placas(p)
        c = mist(chapado('#54392a', len(p)), rgb('#3b261d'), ruido(p, 6))
        anel = np.sin(d * 34) * 0.5 + 0.5
        c = mist(c, rgb('#80573a'), deg(0.5, 0.9, anel) * 0.5)
        c = mist(c, rgb('#f2b13c'), deg(0.2, 0.12, d) * np.where(qual > 6, 0.7, 1))
        c = mist(c, rgb('#ffd982'), deg(0.1, 0.04, d) * 0.7)
        c = mist(c, rgb('#23150f'), deg(0.1, 0.02, borda))
        return mist(c, rgb('#e0a038'), deg(0.24, 0.18, p[:, 2]))
    v = [elip(tuple(CEN), tuple(RAI)), rosca((0, 0.98, 0.16), 1.0, 0.14, (math.pi / 2, 0, 0), (1.03, 1, 1.05))]
    b.add('corpo', fundir(v, 'casco', 0.04, 4, 1800, relevo), casco)

    escama = pelo('#b9ac55', '#d9cf83', '#8f8238', (3, 3, 3))

    def pele(p, n):
        c = escama(p, n)
        g = np.floor(p * 5.2)
        h = np.abs(np.sin(g @ np.array([12.99, 78.2, 37.7])) * 43758.5) % 1
        m = np.linalg.norm(p * 5.2 - g - 0.5, axis=1)
        return mist(c, rgb('#e8562c'), deg(0.36, 0.26, m) * (h > 0.72))

    def barriga(p, n):
        c = mist(chapado('#f3df98', len(p)), rgb('#e0bf63'), ruido(p, 4) * 0.7)
        sulco = np.minimum(np.abs((p[:, 1] * 3.1) % 1 - 0.5) / 3.1, np.abs(p[:, 0]))
        c = mist(c, rgb('#a97a34'), deg(0.03, 0.012, sulco) * 0.85)
        return c
    b.add('corpo', fundir([elip((0, 0.92, -0.26), (0.8, 0.84, 0.52)), caixa_macia((0, 0.85, -0.4), (0.62, 0.66, 0.36), 0.3)], 'barriga', 0.045, 6, 420), barriga)
    pes = []
    for s in (-1, 1):
        pes += [capsula((s * 0.5, 0.42, -0.12), (s * 0.54, 0.18, -0.42), 0.32, 0.23), elip((s * 0.55, 0.13, -0.56), (0.28, 0.15, 0.32))]
    pes += [capsula((0, 0.24, 1.1), (0, 0.18, 1.5), 0.14, 0.05)]
    b.add('corpo', fundir(pes, 'pernas', 0.04, 5, 420), pele)
    b.add('corpo', fundir([elip((s * 0.55 + d, 0.09, -0.84 + abs(d) * 0.3), (0.065, 0.06, 0.08)) for s in (-1, 1) for d in (-0.15, 0, 0.15)], 'unhas', 0.02, 1, 110), liso('#fff1cf'))
    lenco(b, 1.66, -0.24, 0.46, 0.14, poa('#2f7ff0', '#fff6e4'), tomba=0.2)

    b.pivos['cabeca'] = (0, 1.6, -0.2)
    v = [capsula((0, 1.5, -0.15), (0, 1.95, -0.28), 0.36, 0.38), elip((0, 2.24, -0.34), (0.66, 0.56, 0.66)), elip((0, 2.06, -0.78), (0.46, 0.33, 0.36))]
    v += [elip((s * 0.4, 2.0, -0.56), (0.26, 0.24, 0.3)) for s in (-1, 1)]

    def cara(p, n):
        c = escama(p, n)
        c = mist(c, rgb('#efe3a6'), deg(2.1, 1.85, p[:, 1]) * deg(-0.35, -0.7, p[:, 2]) * 0.7)
        for x, y, z, r in ((0.6, 2.1, -0.42, 0.13), (0.62, 2.36, -0.24, 0.09), (0.5, 1.9, -0.36, 0.08), (0.22, 2.7, -0.7, 0.08), (0.0, 2.62, -0.86, 0.1), (0.56, 1.98, -0.64, 0.07)):
            for s in (-1, 1):
                d = np.linalg.norm(p - np.array([s * x, y, z]), axis=1)
                c = mist(c, rgb('#e8562c'), deg(r * 1.05, r * 0.8, d))
        for s in (-1, 1):
            c = mist(c, rgb('#4b3f1b'), deg(0.05, 0.03, np.linalg.norm(p - np.array([s * 0.1, 2.24, -1.1]), axis=1)))
        return c
    b.add('cabeca', fundir(v, 'cabeca', 0.042, 7, 950), cara)
    olhos(b, 0.36, 2.42, -0.78, (0.34, 0.4, -0.85), 0.225, '#3f2a10', escama, (liso('#fff8ea', 0.2), 0.105, 1.08), corte=0.5)
    boca(b, (0, 1.95, -1.12), (0, -0.05, -1), 0.24)
    chapeu(b, (0, 2.68, 0.0), 0.42, 0.9, liso('#2f7ff0'))
    bracos(b, (0.76, 1.24, -0.24), (0.5, 0.86, -0.92), 0.21, pele)
    return b


def bolota():
    b = Bicho('bolota', '#ff7ab8')
    CEN, RAI = np.array([0, 1.0, 0.26]), np.array([0.98, 1.06, 0.92])

    def cinta(p):  # três cintas móveis nas costas, como no tatu-bola de verdade
        y = (p[:, 1] - 0.72) / 0.2
        return y, (y > 0) & (y < 3) & (p[:, 2] > -0.05)

    def relevo(p, n):
        y, tem = cinta(p)
        return np.where(tem, 0.085 * deg(0, 0.35, y % 1) * deg(1.0, 0.86, y % 1), 0.035 * (p[:, 2] > 0)) * deg(-0.1, 0.12, p[:, 2])

    def casca(p, n):
        a, y = np.arctan2(p[:, 0], p[:, 2] + 0.2), p[:, 1]
        u, v = a * 7.5, y * 8.5
        u = u + (np.floor(v) % 2) * 0.5
        d = np.hypot((u % 1) - 0.5, (v % 1) - 0.5)
        c = mist(chapado('#c98a55', len(p)), rgb('#dca873'), ruido(p, 5))
        c = mist(c, rgb('#8b5531'), deg(0.38, 0.5, d) * 0.75)
        c = mist(c, rgb('#f0c794'), deg(0.22, 0.08, d) * 0.6)
        yy, tem = cinta(p)
        faixa = mist(chapado('#a9683c', len(p)), rgb('#d59a63'), deg(0.1, 0.8, yy % 1))
        dente = np.abs((a * 5.2) % 1 - 0.5)
        faixa = mist(faixa, rgb('#7d4827'), deg(0.44, 0.49, dente) * 0.7)
        faixa = mist(faixa, rgb('#5c321b'), deg(0.1, 0.0, yy % 1))
        return np.where(tem[:, None], faixa, c)
    b.add('corpo', fundir([elip(tuple(CEN), tuple(RAI))], 'casca', 0.036, 2, 1700, relevo), casca)

    rosa = pelo('#f3bd9b', '#ffdcc2', '#dc9a78', (3, 3, 3))
    v = [elip((0, 0.92, -0.22), (0.76, 0.84, 0.58)), elip((0, 0.55, -0.1), (0.76, 0.46, 0.6)), elip((0, 1.55, -0.12), (0.46, 0.34, 0.44))]
    for s in (-1, 1):
        v += [capsula((s * 0.42, 0.36, -0.2), (s * 0.45, 0.15, -0.5), 0.27, 0.17), elip((s * 0.46, 0.11, -0.64), (0.22, 0.13, 0.32))]
    b.add('corpo', fundir(v, 'barriga', 0.042, 7, 750), lambda p, n: mist(rosa(p, n), rgb('#fff0dc'), deg(0.5, 0.15, np.abs(p[:, 0])) * deg(-0.45, -0.7, p[:, 2]) * deg(0.35, 0.6, p[:, 1]) * 0.75))
    b.add('corpo', fundir([elip((s * 0.46 + d, 0.08, -0.93 + abs(d) * 0.35), (0.055, 0.05, 0.09)) for s in (-1, 1) for d in (-0.12, 0, 0.12)], 'unhas', 0.018, 1, 110), liso('#fff1cf'))
    rabo = tubo([(0, 0.4, 1.0), (0, 0.24, 1.35), (0, 0.2, 1.68), (0, 0.3, 1.95)], [0.24, 0.18, 0.12, 0.05])
    b.add('corpo', fundir(rabo, 'rabo', 0.028, 3, 220), lambda p, n: mist(chapado('#c98a55', len(p)), rgb('#7d4827'), deg(0.3, 0.46, np.abs((p[:, 2] * 7) % 1 - 0.5)) * 0.8))
    # Saiote de xadrez rosa.
    babado = lambda r, a: 0.036 * math.sin(a * 11) * max(0, r - 0.8) * 6
    saia = [(0.8, 0.72), (0.9, 0.64), (1.04, 0.5), (1.19, 0.34), (1.2, 0.31), (1.03, 0.45), (0.86, 0.58), (0.76, 0.68)]
    def pano_saia(p, n):
        c = xadrez('#ff7ab8', '#e04a94', '#fff1f7', 0.26)(p, n)
        r = np.hypot(p[:, 0], (p[:, 2] - 0.06) / 0.95)
        return mist(c, rgb('#fff6fa'), deg(1.12, 1.14, r))
    sb = torno(saia + [saia[0]], (0, 0.02, 0.06), (0, 0, 0), 1, 88, babado)
    bmesh.ops.scale(sb, vec=(1, 0.95, 1), verts=sb.verts)
    b.add('corpo', acabar(objeto(sb, 'saia')), pano_saia)

    b.pivos['cabeca'] = (0, 1.54, -0.1)
    v = [elip((0, 2.12, -0.12), (0.62, 0.56, 0.62)), capsula((0, 2.0, -0.55), (0, 1.9, -1.14), 0.33, 0.15), elip((0, 1.9, -0.4), (0.44, 0.32, 0.4))]

    def cara(p, n):
        c = rosa(p, n)
        for s in (-1, 1):
            d = np.linalg.norm((p - np.array([s * 0.46, 1.98, -0.56])) / np.array([0.2, 0.14, 0.2]), axis=1)
            c = mist(c, rgb('#ff7f9a'), deg(1.1, 0.35, d) * 0.75)
        return c
    b.add('cabeca', fundir(v, 'cabeca', 0.04, 7, 900), cara)
    b.add('cabeca', fundir([elip((0, 1.93, -1.27), (0.13, 0.11, 0.1))], 'nariz', 0.02, 1, 120), lambda p, n: mist(chapado('#4a2230', len(p)), rgb('#c58a94'), deg(1.97, 2.03, p[:, 1])))
    # Escudo da testa.
    testa = [elip((0, 2.3, -0.02), (0.63, 0.46, 0.62)), elip((0, 2.34, -0.5), (0.3, 0.26, 0.26))]
    b.add('cabeca', fundir(testa, 'testa', 0.036, 5, 460), casca)
    for s in (-1, 1):
        o = casco_de([((s * 0.42, 2.5, 0.12), (0.14, 0.13, 0.11)), ((s * 0.6, 2.86, 0.18), (0.21, 0.2, 0.11)), ((s * 0.72, 3.16, 0.22), (0.09, 0.09, 0.08))])
        def orelha(p, n, s=s):
            d = np.abs((p[:, 0] - s * (0.42 + (p[:, 1] - 2.5) * 0.45)))
            return mist(liso('#c98a55')(p, n), rgb('#ff9fb0'), deg(0.13, 0.08, d) * (n[:, 2] < -0.1) * deg(2.5, 2.62, p[:, 1]) * deg(3.2, 3.08, p[:, 1]))
        b.add('cabeca', fundir([o], 'orelha', 0.024, 4, 240), orelha)
    olhos(b, 0.36, 2.26, -0.6, (0.4, 0.36, -0.82), 0.215, '#4a1c2c', rosa, (liso('#7d4827'), 0.045, 1.0), corte=0.66)
    # Cílios.
    for s in (-1, 1):
        for jogo in (0, 1):
            cil = []
            for k in range(3):
                a = Vector((s * (0.53 + 0.012 * k), 2.36 - 0.075 * k + (0.02 if jogo else 0), -0.63 + 0.03 * k))
                cil.append(casco_simples(a, a + Vector((s * (0.13 - 0.01 * k), 0.085 - 0.05 * k, -0.02)), 0.022, 0.008))
            b.add(f'olhos{jogo}', acabar(objeto(cil, 'cilios')), liso('#2a1418', 0), 0.6)
    boca(b, (0, 1.76, -0.98), (0, -0.45, -0.9), 0.17, riso=1.45)
    b.add('corpo', fundir([rosca((0, 1.46, -0.14), 0.46, 0.075, (0.16, 0, 0))], 'fita', 0.03, 3, 300), liso('#ff5fa8'))
    M = chapeu(b, (0, 2.66, 0.1), 0.34, 0.62, liso('#ff5fa8'))
    # Laço de fita no pescoço.
    laco = [elip((0, 1.24, -0.8), (0.1, 0.1, 0.09))]
    for s in (-1, 1):
        laco += [casco_de([((s * 0.07, 1.24, -0.79), 0.04), ((s * 0.36, 1.37, -0.76), (0.05, 0.07, 0.05)), ((s * 0.36, 1.11, -0.78), (0.05, 0.07, 0.05))])]
        laco += [casco_de([((s * 0.05, 1.18, -0.81), 0.04), ((s * 0.13, 0.9, -0.85), 0.042), ((s * 0.24, 0.94, -0.83), 0.042)])]
    b.add('corpo', fundir(laco, 'laco', 0.02, 2, 420), liso('#ff5fa8'))
    bracos(b, (0.68, 1.2, -0.2), (0.48, 0.86, -0.92), 0.17, rosa)
    return b


# ------------------------------------------------------------------ textura


def material_assar(img):
    m = bpy.data.materials.new('assar')
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    at, em, out, im = (t.nodes.new(k) for k in ('ShaderNodeAttribute', 'ShaderNodeEmission', 'ShaderNodeOutputMaterial', 'ShaderNodeTexImage'))
    at.attribute_name = 'idpeca'
    t.links.new(at.outputs['Color'], em.inputs['Color'])
    t.links.new(em.outputs[0], out.inputs[0])
    im.image = img
    t.nodes.active = im
    return m, im


def assar(partes, tipo, lado, amostras, **op):
    img = bpy.data.images.new('b_' + tipo, lado, lado, float_buffer=True, is_data=True, alpha=True)
    img.pixels.foreach_set(np.zeros(lado * lado * 4, 'f'))
    mat, _ = material_assar(img)
    for ob in partes.values():
        ob.data.materials.clear()
        ob.data.materials.append(mat)
    cena.cycles.samples = amostras
    r = cena.render.bake
    r.use_clear, r.margin, r.margin_type = False, 6 * lado // 1024 + 2, 'EXTEND'
    # Olhos e bocas alternativos ocupam o mesmo lugar: na sombra de contato, cada jogo é assado sozinho.
    troca = lambda n: n[:-1] in ('olhos', 'boca')
    for jogo in ('0', '1', '2') if tipo == 'AO' else ('todos',):
        bpy.ops.object.select_all(action='DESELECT')
        for nome, ob in partes.items():
            meu = jogo == 'todos' or (nome[-1] == jogo if troca(nome) else True)
            ob.hide_render = not meu
            if meu and (jogo in ('todos', '0') or troca(nome)):
                ob.select_set(True)
                bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type=tipo, target='IMAGE_TEXTURES', use_clear=False, **op)
    px = np.empty(lado * lado * 4, 'f')
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    bpy.data.materials.remove(mat)
    return px.reshape(lado, lado, 4)


def montar(b):
    """Junta as peças por parte, abre as UVs num atlas só, assa e pinta."""
    partes = {}
    for nome in dict.fromkeys(p for p, _ in b.pecas):
        obs = [o for p, o in b.pecas if p == nome]
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        obs[0].name = obs[0].data.name = f'{b.nome}_{nome}'
        partes[nome] = obs[0]

    bpy.ops.object.select_all(action='DESELECT')
    for o in partes.values():
        o.select_set(True)
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = partes['corpo']
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in partes.values():  # olhos e bocas ganham mais textura
        me = o.data
        e = np.empty(len(me.polygons), 'f')
        me.attributes['escala_uv'].data.foreach_get('value', e)
        uv = np.empty(len(me.loops) * 2, 'f')
        me.uv_layers.active.data.foreach_get('uv', uv)
        tot = np.empty(len(me.polygons), 'i')
        me.polygons.foreach_get('loop_total', tot)
        me.uv_layers.active.data.foreach_set('uv', (uv.reshape(-1, 2) * np.repeat(e, tot)[:, None]).ravel())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0035)
    bpy.ops.object.mode_set(mode='OBJECT')

    ids = assar(partes, 'EMIT', TEX, 1)
    pos = assar(partes, 'POSITION', TEX, 1)
    nor = assar(partes, 'NORMAL', TEX, 1, normal_space='OBJECT')
    ao = assar(partes, 'AO', TEX // 2, 24 if RAPIDO else 96)[:, :, 0]
    ao = np.asarray(Image.fromarray(ao).resize((TEX, TEX), Image.BILINEAR))

    i = np.rint(ids[:, :, 0] * 64).astype(int)
    img = np.zeros((TEX, TEX, 3), 'f')
    img[:] = rgb('#a07050')
    for k, tinta in enumerate(b.tintas, 1):
        m = i == k
        if not m.any():
            print('  peça sem textura:', b.nome, k)
            continue
        P, Q = pos[m][:, :3].astype('f8'), nor[m][:, :3].astype('f8') * 2 - 1
        p, n = np.stack((-P[:, 0], P[:, 2], P[:, 1]), 1), np.stack((-Q[:, 0], Q[:, 2], Q[:, 1]), 1)
        img[m] = tinta(p, n)
    # Sombra de contato quente, em vez de cinza.
    s = np.clip((ao - 0.12) / 0.83, 0, 1)[..., None] ** 0.9
    img = np.clip(img * (np.array([0.42, 0.27, 0.27]) + (1 - np.array([0.42, 0.27, 0.27])) * s), 0, 1)
    img = img.reshape(TEX // 2, 2, TEX // 2, 2, 3).mean((1, 3))
    srgb = np.where(img <= 0.0031308, img * 12.92, 1.055 * img ** (1 / 2.4) - 0.055)
    foto = Image.fromarray((srgb[::-1] * 255 + 0.5).astype('u1'))
    arq = os.path.join(AQUI, 'texturas', b.nome + '.png')
    os.makedirs(os.path.dirname(arq), exist_ok=True)
    foto.save(arq)

    mat = bpy.data.materials.new(b.nome)
    mat.use_nodes = True
    t = mat.node_tree
    bs = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
    im = t.nodes.new('ShaderNodeTexImage')
    im.image = bpy.data.images.load(arq)
    im.image.pack()
    t.links.new(im.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value = 0.62
    for nome, o in partes.items():
        o.data.materials.clear()
        o.data.materials.append(mat)
        for a in ('idpeca', 'escala_uv'):
            o.data.attributes.remove(o.data.attributes[a])
        # Pivô: pescoço e ombros, para girar no lugar certo.
        pv = C @ Vector(b.pivos.get('cabeca' if nome[:-1] in ('olhos', 'boca') else nome, (0, 0, 0)))
        o.data.transform(Matrix.Translation(-pv))
        o.location = pv
        o.hide_render = nome[:-1] in ('olhos', 'boca') and nome[-1] != '0'
    return partes, foto


# ------------------------------------------------------------------ saída


def b64(a):
    return base64.b64encode(a.tobytes()).decode()


def exportar(ob):
    """Triângulos com posição (int16), normal (int8) e UV (uint16), já nas coordenadas do jogo."""
    me = ob.data
    me.calc_loop_triangles()
    nl, nt = len(me.loops), len(me.loop_triangles)
    vi, co = np.empty(nl, 'i'), np.empty(len(me.vertices) * 3, 'f')
    no, uv, tri = np.empty(nl * 3, 'f'), np.empty(nl * 2, 'f'), np.empty(nt * 3, 'i')
    me.loops.foreach_get('vertex_index', vi)
    me.vertices.foreach_get('co', co)
    me.corner_normals.foreach_get('vector', no)
    me.uv_layers.active.data.foreach_get('uv', uv)
    me.loop_triangles.foreach_get('loops', tri)
    co, no, uv = co.reshape(-1, 3)[vi], no.reshape(-1, 3), uv.reshape(-1, 2)
    jogo = lambda a: np.stack((-a[:, 0], a[:, 2], a[:, 1]), 1)
    linha = np.concatenate((np.rint(jogo(co) * 8000), np.rint(jogo(no) * 127), np.rint(np.clip(uv, 0, 1) * 65535)), 1).astype('i4')
    unicos, idx = np.unique(linha, axis=0, return_inverse=True)
    idx = idx.reshape(-1)[tri]
    assert len(unicos) < 65536 and np.abs(unicos[:, :3]).max() < 32767
    return {'n': len(unicos), 't': nt, 'p': b64(unicos[:, :3].astype('<i2')), 'm': b64(unicos[:, 3:6].astype('i1')),
            'u': b64(unicos[:, 6:8].astype('<u2')), 'i': b64(idx.astype('<u2'))}


def luzes():
    def area(nome, loc, alvo, tam, forca, cor):
        l = bpy.data.lights.new(nome, 'AREA')
        l.size, l.energy, l.color = tam, forca, cor
        o = bpy.data.objects.new(nome, l)
        o.location = loc
        o.rotation_euler = (Vector(alvo) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        cena.collection.objects.link(o)
    area('chave', (-4, -6, 7), (0, 0, 1.8), 4, 620, (1, 0.93, 0.82))
    area('contra', (4, 5, 5), (0, 0, 2), 3, 520, (0.55, 0.9, 1))
    area('preenche', (6, -5, 2), (0, 0, 1.6), 5, 170, (1, 0.72, 0.6))
    w = cena.world
    w.use_nodes = True
    f = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    f.inputs[0].default_value, f.inputs[1].default_value = (0.75, 0.8, 0.9, 1), 0.42
    c = bpy.data.cameras.new('camera')
    o = bpy.data.objects.new('camera', c)
    cena.collection.objects.link(o)
    cena.camera = o
    cena.view_settings.view_transform = 'Standard'
    return o


def foto(cam, loc, alvo, lente, lado, amostras, arq):
    cam.location = loc
    cam.rotation_euler = (Vector(alvo) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lente
    r = cena.render
    r.resolution_x, r.resolution_y = lado if isinstance(lado, tuple) else (lado, lado)
    r.film_transparent, r.image_settings.file_format, r.image_settings.color_mode = True, 'PNG', 'RGBA'
    cena.cycles.samples, cena.cycles.use_denoising = amostras, True
    r.filepath = arq
    bpy.ops.render.render(write_still=True)


def webp(img, q):
    s = io.BytesIO()
    img.save(s, 'WEBP', quality=q, method=6)
    return 'data:image/webp;base64,' + base64.b64encode(s.getvalue()).decode()


def fazer(f):
    """Um bicho inteiro: modela, assa, fotografa e guarda o resultado parcial em obra/."""
    os.makedirs(OBRA, exist_ok=True)
    os.makedirs(os.path.join(AQUI, 'previa'), exist_ok=True)
    b = f()
    partes, tex = montar(b)
    dados = {'pivos': {k: [round(x, 4) for x in v] for k, v in b.pivos.items()}, 'textura': webp(tex, 86),
             'partes': {k: exportar(o) for k, o in partes.items()}}
    print(b.nome, 'triângulos por parte:', {k: p['t'] for k, p in dados['partes'].items()}, flush=True)

    def cara(jogo):
        for k, o in partes.items():
            o.hide_render = k[:-1] in ('olhos', 'boca') and k[-1] != str(jogo)
    arq = os.path.join(AQUI, 'previa', b.nome)
    cam, lado, am = luzes(), (420 if RAPIDO else 640), (12 if RAPIDO else 48)
    if not SEM_FOTOS:
        for jogo, nome, loc, alvo in ((0, 'frente', (3.0, -9.2, 4.3), (0, -0.25, 1.62)), (0, 'costas', (-4.5, 8.0, 6.5), (0, 0, 1.5)),
                                      (1, 'feliz', (-2.2, -9.0, 4.6), (0, -0.25, 1.62)), (2, 'triste', (0.6, -9.4, 4.2), (0, -0.25, 1.62))):
            cara(jogo)
            foto(cam, loc, alvo, 85, lado, am, f'{arq}_{nome}.png')
    cara(0)
    foto(cam, (1.9, -7.2, 3.3), (0, -0.35, 2.2), 100, 384, 24 if RAPIDO else 96, arq + '_retrato.png')
    dados['retrato'] = webp(Image.open(arq + '_retrato.png').convert('RGBA'), 90)
    with open(os.path.join(OBRA, b.nome + '.json'), 'w') as g:
        json.dump(dados, g, separators=(',', ':'))
    for o in [o for o in cena.collection.objects if o.type in ('LIGHT', 'CAMERA')]:
        bpy.data.objects.remove(o)
    col = bpy.data.collections.new(b.nome)
    cena.collection.children.link(col)
    dono = bpy.data.objects.new(b.nome, None)
    col.objects.link(dono)
    for k, o in partes.items():
        cena.collection.objects.unlink(o)
        col.objects.link(o)
        o.parent = dono
        o.hide_render = o.hide_viewport = k[:-1] in ('olhos', 'boca') and k[-1] != '0'
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OBRA, b.nome + '.blend'), compress=True)


def juntar():
    """Reúne os quatro no bichos.js do jogo e num .blend só."""
    ordem, saida = ('capi', 'tuca', 'juba', 'bolota'), {}
    for i, nome in enumerate(ordem):
        with open(os.path.join(OBRA, nome + '.json')) as f:
            saida[nome] = json.load(f)
        with bpy.data.libraries.load(os.path.join(OBRA, nome + '.blend')) as (de, para):
            para.collections = [nome]
        cena.collection.children.link(para.collections[0])
        bpy.data.objects[nome].location.x = (i - 1.5) * 2.9
    with open(os.path.join(AQUI, '..', 'docs', 'bichos.js'), 'w') as f:
        f.write('// Gerado por modelos/bichos.py no Blender. Não edite à mão: mude o script e exporte de novo.\n')
        f.write('const BICHOS_3D = ' + json.dumps(saida, separators=(',', ':')) + ';\n')
    if not SEM_FOTOS:
        foto(luzes(), (0, -21, 7.5), (0, 0, 1.55), 62, (1500, 600), 24 if RAPIDO else 128, os.path.join(AQUI, 'previa', 'turma.png'))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(AQUI, 'bichos.blend'), compress=True)


if JUNTAR:
    juntar()
for f in (capi, tuca, juba, bolota):
    if f.__name__ in SO:
        fazer(f)
