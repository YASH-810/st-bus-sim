# Builds public/models/lalpari.dat (a gzipped GLB):  blender --background --factory-startup --python tools/build-bus.py
# Everything is authored in game axes: +X left, +Y up, +Z forward, origin on the road under the rear axle.
import bpy, bmesh, gzip, math, os, sys
from mathutils import Vector, Matrix

F, B, W, TOP, FLOOR, R = 7.5, -3.5, 1.25, 2.97, 1.08, .26
AXLE, TYRE, SILL, HEAD = 6.2, .5, 1.75, 2.62
WTOP, VENT = 2.35, (2.475, 2.62)  # main windows stop here, slim vents sit above
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'public', 'models', 'lalpari.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
V = lambda x, y, z: Vector((x, -z, y))

def lin(h): return [((c / 255 + .055) / 1.055) ** 2.4 if c > 10 else c / 3294 for c in bytes.fromhex(h)]
MATS = {}
def material(name, hexa, rough=.6, metal=0, alpha=1, double=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*lin(hexa), 1); p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal; p.inputs['Alpha'].default_value = alpha
    if alpha < 1: m.surface_render_method = 'BLENDED'
    m.use_backface_culling = not double; MATS[name] = m
for a in [('red', 'dc1a14', .3), ('black', '1a1817', .5), ('band', '343233', .55), ('white', 'f0efea', .5), ('pole', '4b4038', .5, .4), ('mesh', '34312e', .7), ('rubber', '1b1b1c', .85), ('yellow', 'eab00c', .5), ('lining', '8b9963', .5), ('floor', '94887a', .85), ('seat', '17503c', .36), ('chrome', '9aa09e', .42, .55), ('bronze', '5f4b3b', .36, .6), ('under', '3b3d2b', .8), ('wicker', '4a3022', .85), ('strap', '2a2725', .6), ('tread', '7f7567', .5, .5), ('weave', '2e6aa8', .6), ('hide', '183c62', .5), ('perf', '37322d', .55), ('knob', 'b81714', .4), ('fabric', '1436b4', .85), ('grille', '57524d', .5), ('back', '1c201a', .45), ('rexine', '595c60', .4, .6),
          ('dash', '2b2622', .45), ('steel', '8c9092', .4, .8), ('alu', 'a8987f', .45, .4), ('rim', '4d4741', .7, .2), ('headrest', 'e4dfcf', .8), ('olive', '8b9963', .5), ('marigold', 'f08a12', .8), ('leaf', '3c6a2a', .8),
          ('lampHead', 'b3ae9e', .2), ('lampTail', 'c41a14', .3), ('lampBrake', '9c1610', .3), ('lampLeft', 'd9780c', .3), ('lampRight', 'd9780c', .3), ('lampReverse', 'e8e8e0', .3), ('glass', '5d7378', .06, 0, .22, True), ('tint', '191a1b', .08, 0, .62, True), ('frame', '45423f', .5), ('sky', '2f86c9', .5), ('lamp', 'c9ccc8', .22, .85), ('wheel', '453c34', .4, .25), ('boot', '3a332e', .3), ('teal', '0c5356', .3), ('pedal', 'c4b89c', .36, .5), ('gold', 'c98a1c', .5)]: material(*a)

FULL = '--light' not in sys.argv  # --light: same shapes with fewer sides on small parts, for traffic
static = []
def make(name, verts, faces, mat, keep=True, smooth=40):
    me = bpy.data.meshes.new(name); me.from_pydata([V(*v) for v in verts], [], faces); me.materials.append(MATS[mat])
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    if keep: static.append(o)
    return o
def box(x, y, z, w, h, d, mat, bev=0, rx=0, ry=0, rz=0, seg=2, keep=True, edges=None, taper=1):
    if keep and not FULL: seg, bev = 1, bev if bev >= .02 else 0
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x * w, v.co.y * h, v.co.z * d))
    if bev:
        es = [e for e in bm.edges if edges is None or abs((e.verts[0].co - e.verts[1].co).normalized()[edges]) > .9]
        bmesh.ops.bevel(bm, geom=es, offset=bev, segments=seg, affect='EDGES', profile=.5)
    if taper != 1:
        for v in bm.verts: k = max(0, v.co.y / h - .05) / .45; v.co.x *= 1 + (taper - 1) * k * k
    M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(rz, 4, 'Z')
    bm.verts.index_update(); vs = [tuple(M @ v.co) for v in bm.verts]; fs = [[v.index for v in f.verts] for f in bm.faces]; bm.free()
    return make('part', vs, fs, mat, keep)
def tube(pts, r, mat, seg=8, keep=True, closed=False):
    if keep and not FULL: seg = min(seg, 3 if r < .011 else 4 if r < .021 else 6)
    pts = [Vector(p) for p in pts]; n = len(pts); vs, fs, up = [], [], None
    for i, p in enumerate(pts):
        a, b = (pts[i - 1], pts[(i + 1) % n]) if closed else (pts[max(0, i - 1)], pts[min(n - 1, i + 1)])
        t = (b - a).normalized()
        if up is None: up = t.orthogonal().normalized()
        up = (up - t * up.dot(t)).normalized(); q = t.cross(up)
        vs += [tuple(p + (up * math.cos(k * math.tau / seg) + q * math.sin(k * math.tau / seg)) * r) for k in range(seg)]
    for i in range(n if closed else n - 1):
        for k in range(seg): a, b = i * seg, ((i + 1) % n) * seg; fs.append((a + k, a + (k + 1) % seg, b + (k + 1) % seg, b + k))
    if not closed and (FULL or not keep or r > .021): fs += [tuple(range(seg)), tuple(range((n - 1) * seg, n * seg))]
    return make('tube', vs, fs, mat, keep)
def lathe(prof, mat, seg=32, c=(0, 0, 0), axis='x', keep=True):
    if keep and not FULL: seg = min(seg, 10)
    vs, fs = [], []
    for a, r in prof:
        for k in range(seg):
            u, v = r * math.cos(k * math.tau / seg), r * math.sin(k * math.tau / seg)
            vs.append((c[0] + a, c[1] + u, c[2] + v) if axis == 'x' else (c[0] + u, c[1] + v, c[2] + a))
    for i in range(len(prof) - 1):
        for k in range(seg): fs.append((i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k))
    return make('lathe', vs, fs, mat, keep)
def join(objs, name, origin=(0, 0, 0)):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38 if FULL else 46))
    p = V(*origin); o.data.transform(Matrix.Translation(-p)); o.location = p
    return o

def rr(a0, a1, b0, b1, r, n=4):  # rounded rectangle outline
    n = n if FULL else 1; r = min(r, (a1 - a0) / 2 - .001, (b1 - b0) / 2 - .001)
    return [(ca + r * math.cos(q + math.pi / 2 * k / n), cb + r * math.sin(q + math.pi / 2 * k / n)) for ca, cb, q in ((a1 - r, b1 - r, 0), (a0 + r, b1 - r, math.pi / 2), (a0 + r, b0 + r, math.pi), (a1 - r, b0 + r, 1.5 * math.pi)) for k in range(n + 1)]
def prism(pr, x0, x1, mat, keep=True, soft=0):  # outline in (z, y), pushed along x
    n = len(pr); o = make('prism', [(x, y, z) for x in (x0, x1) for z, y in pr], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))], mat, keep)
    if soft and FULL:
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > .3], offset=soft, segments=2, affect='EDGES', profile=.5); bm.to_mesh(o.data); bm.free()
    return o
# ---- Body shell: rounded hull, hollowed, then windows, door and arches are cut out
def front_shift(x, y): return .13 * (x / W) ** 2 + .15 * max(0, (y - 1.5) / 1.5)
def shape(x, y, z):
    t = max(0, min(1, (z - F + .7) / .7)); u = max(0, min(1, (y - 2.72) / (TOP - 2.72)))
    return x, y + .12 * u * (1 - (x / W) ** 2), z - t * front_shift(x, y)
def hull(w, y0, y1, z0, z1, r, mat, ycuts, zcuts=()):
    e = [r * math.tan(math.radians(a)) for a in ((0, 11, 22, 33.5, 45) if FULL or mat == 'red' else (0, 22, 45))]
    xs = sorted({*[s * (w - r + k) for s in (1, -1) for k in e], -.7, -.35, 0, .35, .7})
    ys = sorted({y0, *ycuts, *[y1 - r + k for k in e]}); zs = sorted({*[z0 + r - k for k in e], *[z1 - r + k for k in e], z1 - .7, z1 - .45, *zcuts})
    A, idx, vs, fs = (xs, ys, zs), {}, [], []
    def vid(i, j, k):
        if (i, j, k) not in idx:
            p = Vector((xs[i], ys[j], zs[k])); c = Vector((max(-w + r, min(w - r, p.x)), min(y1 - r, p.y), max(z0 + r, min(z1 - r, p.z)))); d = p - c
            if d.length > 1e-6: p = c + d.normalized() * r
            idx[i, j, k] = len(vs); vs.append(shape(*p))
        return idx[i, j, k]
    for ax in range(3):
        a, b = [q for q in range(3) if q != ax]
        for end in (0, len(A[ax]) - 1):
            for i in range(len(A[a]) - 1):
                for j in range(len(A[b]) - 1):
                    q = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)): t = [0] * 3; t[ax] = end; t[a] = i + di; t[b] = j + dj; q.append(vid(*t))
                    fs.append(q)
    return make('hull', vs, fs, mat, False)
STRIPE = (1.05, 1.125)
body = hull(W, .53, TOP, B, F, R, 'red', [*STRIPE, SILL - .09, HEAD + .08])
inner = hull(W - .05, FLOOR, TOP - .05, B + .05, F - .05, R - .05, 'lining', [1.5, 2.7])

LEFT = [(B + .22 + i * 1.13, B + .22 + i * 1.13 + .98) for i in range(7)]; RIGHT = [(B + .22 + i * 1.2, B + .22 + i * 1.2 + 1.04) for i in range(7)]
CABL, SLIDER, DRIVER, QUARTER, DOOR = (6.1, 7.3), (5.16, 5.98), (6.14, 6.9), (7.0, 7.3), (4.6, 5.53)
SIDES = ((1, [*LEFT, CABL]), (-1, [*RIGHT, SLIDER, DRIVER, QUARTER]))
# The driver's own windows stay full height so the mirror is never hidden
def panes(s, a): return [(1.5, HEAD)] if s < 0 and a == DRIVER[0] else [(1.62, HEAD)] if s < 0 and a > 6 else [(SILL, WTOP), VENT]
cut = []
def cutter(*a, **k): cut.append(box(*a, 'rubber', keep=False, **k))
for s, wins in SIDES:
    for a, b in wins:
        for y0, y1 in panes(s, a): cutter(s * W, (y0 + y1) / 2, (a + b) / 2, .3, y1 - y0, b - a, bev=.14 if (a, b) == QUARTER else .07, edges=0, seg=4 if FULL else 1)
KERB = (6.92, 7.3, 1.24, 1.56)
for s in (1, -1): cutter(s * W, 1.4, 7.11, .3, .32, .38, bev=.06, edges=0, seg=4)
cutter(0, 2.245, F, 2.2, .91, 1.2, bev=.13, edges=2, seg=5)
for s in (1, -1): cutter(s * .56, 2.17, B, .96, .78, .4, bev=.09, edges=2, seg=4)
cutter(W, (FLOOR + HEAD) / 2 + .01, sum(DOOR) / 2, .3, HEAD - FLOOR, DOOR[1] - DOOR[0])
cutter(1.1, .86, sum(DOOR) / 2, .7, .46, DOOR[1] - DOOR[0])
ARCH = [(-.64, .4), (-.64, .64), (-.5, .95), (-.3, 1.06), (.28, 1.06), (.46, .98), (.58, .8), (.62, .55), (.62, .4)]  # slanted towards the door, like the real panel
for z in (0, AXLE):
    for s in (1, -1): cut.append(prism([(z + a, y) for a, y in ARCH], s * .82, s * 1.42, 'under', False))
cut.insert(0, box(0, .7, (B + .06 + 6.95) / 2, 2.38, .56, 6.95 - B - .06, 'under', keep=False))  # hollow underneath: skirts hang either side of the chassis
def boolean(a, b):
    m = a.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.solver = 'MANIFOLD'; m.object = b
    bpy.context.view_layer.objects.active = a; bpy.ops.object.modifier_apply(modifier=m.name); bpy.data.objects.remove(b)
boolean(body, cut.pop(0)); boolean(body, inner)
for c in cut: boolean(body, c)
assert sum(p.area for p in body.data.polygons) > 120, 'a cut destroyed the body shell'
me = body.data; names = [m.name for m in me.materials]
for n in ('band', 'gold', 'floor', 'lining', 'under', 'back'):
    if n not in names: me.materials.append(MATS[n]); names.append(n)
for p in me.polygons:
    x, y, z = p.center.x, p.center.z, -p.center.y; nx, ny, nz = p.normal.x, p.normal.z, -p.normal.y; n = 'red'
    inward = nx * x + ny * (y - 1.9) + nz * (z - max(B + 1, min(F - 1, z))) < 0 and abs(x) < W - .03 and B + .03 < z < F - .03
    if y < FLOOR - .01 and abs(x) < W - .05 and z < 6.96 and (inward or ny < -.5): n = 'under'
    elif ny > .9 and y < FLOOR + .02 and abs(x) < W - .03: n = 'floor'
    elif inward and y > FLOOR - .01: n = 'lining'
    elif SILL - .05 < y < HEAD + .05 and W - .06 < abs(x) < W - .001 and abs(nx) < .3: n = 'back'  # window reveals
    elif SILL - .09 < y < HEAD + .08 and (abs(nx) > .7 or (nz < -.7 and z < B + .1)): n = 'band'
    elif abs(nx) > .7 and STRIPE[0] < y < STRIPE[1]: n = 'gold'
    p.material_index = names.index(n)
static.append(body)

# ---- Side windows: rounded frames, sliders, latches, glass and safety bars
glass = []
def pane(pts): glass.append(make('pane', pts, [tuple(range(len(pts)))], 'glass', False))
def ring(s, y0, y1, a, b, rad, mat='alu', kerb=False):
    xi, xo = s * (W - .052), s * (W + .002)
    tube([(xo, y, z) for y, z in rr(y0 - .004, y1 + .004, a - .004, b + .004, rad)], .021, 'frame', 8, closed=True)
    tube([(s * (W - .02), y, z) for y, z in rr(y0 + .014, y1 - .014, a + .014, b - .014, rad - .01)], .017, mat, 6, closed=True)
    tube([(xi, y, z) for y, z in rr(y0 - .008, y1 + .008, a - .008, b + .008, rad)], .014, mat if y1 - y0 > .3 and mat != 'back' else 'back', 6, closed=True)
for s, wins in SIDES:
    x = s * (W - .03)
    for a, b in wins:
        for y0, y1 in panes(s, a):
            big = y1 - y0 > .3; slide = big and b - a > .8 and a < 6; ring(s, y0, y1, a, b, .14 if (a, b) == QUARTER else .07, 'alu' if big and not slide else 'back')
            if not slide: pane([(x, y0, a), (x, y0, b), (x, y1, b), (x, y1, a)])
            if slide:  # sliders pushed to the back: dark glass in a beige frame, the front part stands open
                e = a + (b - a) * .7; m = a + (b - a) * .5; glass.append(make('pane', [(x, y0, a), (x, y0, e), (x, y1, e), (x, y1, a)], [(0, 1, 2, 3)], 'tint', False))
                for o in (.008, -.012): tube([(x + s * o, y, z) for y, z in rr(y0 + .024, y1 - .024, a + .024, e, .05)], .019, 'alu', 6, closed=True)
                box(x, (y0 + y1) / 2, m, .034, y1 - y0 - .05, .046, 'alu', .005); box(x - s * .036, (y0 + y1) / 2 - .03, e, .03, .085, .04, 'black', .008)
            elif big and b - a > .8:
                for k in (.3, .6, .88): box(x, (y0 + y1) / 2, a + (b - a) * k, .022, y1 - y0 - .02, .03, 'alu', .004)
        if (a, b) == DRIVER and s < 0:
            for y in (1.78, 1.92): box(x - s * .01, y, (a + b) / 2, .02, .032, b - a - .03, 'alu', .004)
        if b < 4.7:
            for y in (SILL + .1, SILL + .2, SILL + .3):
                tube([(x - s * .055, y, a - .06), (x - s * .055, y, b + .06)], .0095, 'chrome', 8)
                for z in (a - .05, b + .05): box(x - s * .04, y, z, .045, .03, .03, 'chrome', .006)
k0, k1, h0, h1 = KERB
for s in (1, -1):
    x = s * (W - .03); pane([(x, h0, k0), (x, h0, k1), (x, h1, k1), (x, h1, k0)]); ring(s, h0, h1, k0, k1, .06, 'black'); box(x, 1.4, 7.11, .025, .3, .025, 'black', .004)
def fz(x, y): return F - front_shift(x, y)
xs = [-1.1 + i * .22 for i in range(11)]
glass.append(make('pane', [(x, y, fz(x, y) - .03) for y in (1.78, 2.24, 2.71) for x in xs], [(j * 11 + i, j * 11 + i + 1, j * 11 + i + 12, j * 11 + i + 11) for j in (0, 1) for i in range(10)], 'glass', False))
def dense(pts, step=.14):  # split long straights so a frame can follow the curved nose
    out = []
    for i, p in enumerate(pts):
        a, b = Vector(p), Vector(pts[(i + 1) % len(pts)]); n = max(1, round((b - a).length / step)); out += [tuple(a.lerp(b, t / n)) for t in range(n)]
    return out
half = dense(rr(-1.1, 1.1, 1.79, 2.7, .13, 5))  # one-piece windscreen in a thick rubber seal
tube([(x, y, fz(x, y) + .008) for x, y in half], .027, 'black', 10, closed=True)
tube([(x * .982, 2.245 + (y - 2.245) * .965, fz(x, y) + .006) for x, y in half], .012, 'rubber', 8, closed=True)
tube([(x * .985, 2.245 + (y - 2.245) * .97, fz(x, y) - .075) for x, y in half], .03, 'red', 6, closed=True)
for s in (1, -1):
    x0, x1 = sorted((s * .085, s * 1.035)); pane([(x0, 1.78, B + .03), (x1, 1.78, B + .03), (x1, 2.56, B + .03), (x0, 2.56, B + .03)])
    for z, rad, m, g in ((B - .004, .026, 'frame', 0), (B + .03, .018, 'frame', .018), (B + .055, .016, 'back', -.006)): tube([(x, y, z) for x, y in rr(x0 - .005 + g, x1 + .005 - g, 1.78 + g, 2.56 - g, .09)], rad, m, 6, closed=True)

# ---- Front
GHAT = ((-.066, -.028), (-.024, .034), (.006, -.006), (.03, .022), (.066, -.028))  # badge: two hills, our own mark
def face(x, y, w, h, d, mat, out=0, **k): return box(x, y, fz(x, y) + out, w, h, d, mat, ry=math.atan2(2 * .13 * x, W * W), **k)
def across(y, h, d, mat, out=0, half=1.08, n=8, rx=0, bev=0):  # strip that follows the curved nose
    w = 2 * half / n
    for i in range(n): face(-half + w * (i + .5), y, w + .006, h, d, mat, out, rx=rx, bev=bev)
def sweep(pr, half, mat, n=28):  # profile of (height, distance out) carried round the curved nose
    m = len(pr); xs = [-half + 2 * half * i / n for i in range(n + 1)]
    return make('sweep', [(x, y, fz(x, 1.5) + o) for x in xs for y, o in pr], [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for i in range(n) for k in range(m)] + [tuple(range(m)), tuple(range(n * m, n * m + m))], mat, smooth=30)
sweep([(1.7, -.04), (1.692, .012), (1.672, .05), (1.655, .064), (1.632, .066), (1.622, .056), (1.622, -.04)], 1.13, 'red')  # sloping cowl under the glass
sweep([(1.618, -.02), (1.618, .03), (1.606, .03), (1.606, -.02)], 1.1, 'black')  # shadow gap
sweep([(1.602, -.02), (1.602, .04), (1.594, .05), (1.425, .056), (1.41, .048), (1.41, -.02)], .99, 'red')  # bonnet panel
for s in (1, -1):
    for a, b in ((.47, .73),):  # lift handles on brackets
        tube([(s * a, 1.722, fz(a, 1.72)), (s * a, 1.72, fz(a, 1.72) + .045), (s * (a + .03), 1.715, fz(a, 1.72) + .06), (s * (b - .03), 1.715, fz(b, 1.72) + .06), (s * b, 1.72, fz(b, 1.72) + .045), (s * b, 1.722, fz(b, 1.72))], .013, 'black', 10)
        for x in (a, b): face(s * x, 1.72, .05, .04, .014, 'black', .006, bev=.005)
    lathe([(0, .012), (.014, .011), (.022, .005), (.022, .001)], 'black', 10, (s * .3, 1.72, F), 'z')  # washer jets
    for x in (.08, .9):
        for y in (1.45, 1.575): lathe([(0, .009), (.005, .008), (.007, .001)], 'chrome', 8, (s * x, y, fz(x, 1.5) + .052), 'z')
# Bonnet panel: one long slot, two rows of short slots, seams either side
SLOT = ((-.315, .2), (0, .37), (.315, .2))
face(0, 1.573, .68, .018, .012, 'black', .05); face(0, 1.586, .7, .008, .02, 'red', .056)
for y in (1.437, 1.467 - .06):
    for x, w in SLOT: face(x, y + .015, w, .016, .012, 'black', .052); face(x, y + .027, w + .01, .006, .016, 'red', .058)
for x in (-.445, .445): box(x, 1.505, F + .046, .006, .19, .008, 'black')
# Charcoal grille: black backing, slats, a solid middle bar, lamp pods dropping at each end
sweep([(1.36, -.02), (1.36, .006), (1.03, .006), (1.03, -.02)], 1.05, 'black')
def slat(y, h, half, out=.03): sweep([(y + h / 2, 0), (y + h / 2, out - .006), (y + h / 2 - min(.006, h / 3), out), (y - h / 2 + min(.006, h / 3), out), (y - h / 2, out - .006), (y - h / 2, 0)], half, 'grille', 20)
for y, h, half in ((1.347, .028, 1.06), (1.314, .013, 1.05), (1.29, .013, 1.05), (1.266, .013, 1.05), (1.2, .09, 1.06), (1.137, .013, .68), (1.113, .013, .68), (1.089, .013, .68), (1.05, .036, .68)): slat(y, h, half)
for x in (-.445, .445):
    face(x, 1.2, .045, .31, .02, 'grille', .022, bev=.003); face(x, 1.2, .005, .31, .004, 'black', .034)
    lathe([(0, .032), (.02, .032), (.03, .026), (.03, .018), (.024, .016), (.024, .001)], 'grille', 18, (x, 1.075, fz(x, 1.5) + .025), 'z')
lathe([(0, .1), (.03, .1), (.04, .09), (.044, .001)], 'grille', 32, (0, 1.2, F + .02), 'z').data.transform(Matrix.Translation(V(0, 1.2, 0)) @ Matrix.Diagonal((1.25, 1, .85, 1)) @ Matrix.Translation(-V(0, 1.2, 0)))
tube([(.11 * math.cos(a), 1.2 + .074 * math.sin(a), F + .062) for a in [math.tau * k / 32 for k in range(32)]], .007, 'black', 8, closed=True); tube([(a * 1.25, 1.2 + b, F + .066) for a, b in GHAT], .008, 'black', 8)
for s in (1, -1):
    face(s * .865, 1.04, .4, .29, .05, 'grille', .01, bev=.022, seg=3); face(s * .865, 1.01, .35, .2, .03, 'black', .028, bev=.014, seg=3); face(s * .865, 1.01, .315, .165, .03, 'chrome', .034, bev=.012); face(s * .865, 1.01, .295, .146, .02, 'lampHead', .043, bev=.009)
    def lens(hv, mat, out, n=48):  # ribbed glass: shallow ripples in the surface itself, no bars
        us = [-.144 + .288 * k / n for k in range(n + 1)]; x0 = s * .865
        make('lens', [(x0 + u, 1.01 + e * hv(abs(u)), fz(x0 + u, 1.5) + out + .0016 * math.cos(k * math.pi / 2)) for k, u in enumerate(us) for e in (-1, 1)], [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(n)], mat)
    lens(lambda u: .071, 'chrome', .056); lens(lambda u: .016 + .042 * u / .144, 'lampHead', .059)  # bow-tie reflector
    for a, b in ((-.16, .088), (.16, .088), (-.16, -.088), (.16, -.088)): lathe([(0, .008), (.006, .007), (.007, .001)], 'chrome', 6, (s * .865 + a, 1.01 + b, fz(.865 + s * a, 1.5) + .043), 'z')
    ol = 'lampLeft' if s > 0 else 'lampRight'
    face(s * 1.09, 1.47, .19, .085, .05, ol, .014, bev=.014, seg=3); box(s * (W + .002), 1.47, F - .3, .035, .085, .24, ol, .012)
    for dy in (-.022, 0, .022): face(s * 1.09, 1.47 + dy, .17, .003, .004, 'lampTail', .0395)
    lathe([(0, .036), (.01, .036), (.01, .03), (.016, .028), (.018, .001)], 'white', 20, (s * .935, 1.475, fz(.935, 1.5) + .05), 'z')
    lathe([(0, .05), (.02 * s, .05), (.05 * s, .034), (.095 * s, .012), (.1 * s, .001)], 'white', 18, (s * 1.19, 2.86, 6.88)); lathe([(0, .05), (.02 * s, .05), (.05 * s, .034), (.095 * s, .012), (.1 * s, .001)], 'lampTail', 18, (s * 1.19, 2.86, B + .4))
face(1.115, 1.575, .22, .08, .03, 'white', .01, bev=.008); box(W + .002, 1.575, F - .28, .03, .08, .36, 'white', .01)
# Lower panel with four rows of slots
sweep([(1.022, -.02), (1.022, .034), (1.012, .044), (.835, .044), (.825, .034), (.825, -.02)], .445, 'red')
for i in range(4):
    for x, w in SLOT: face(x, .865 + i * .037, w, .018, .012, 'black', .04); face(x, .877 + i * .037, w + .008, .005, .014, 'red', .047)
sweep([(.842, -.02), (.842, .012), (.832, .012), (.832, -.02)], 1.08, 'black')
for s in (1, -1): box(s * .45, .93, F + .012, .006, .2, .01, 'black')
def bumper(pts, y0, y1, t, mat='black'):
    n = len(pts); h = y1 - y0; pr = ((0, y0 + .03), (.02, y0 + h * .3), (.02, y0 + h * .7), (0, y1 - .03), (-.03, y1), (-t, y1), (-t, y0), (-.03, y0)); m = len(pr)
    nr = [(Vector((pts[min(n - 1, i + 1)][0] - pts[max(0, i - 1)][0], pts[min(n - 1, i + 1)][1] - pts[max(0, i - 1)][1]))).normalized() for i in range(n)]
    make('bumper', [(x - d.y * k, y, z + d.x * k) for k, y in pr for (x, z), d in zip(pts, nr)], [(a * n + i, a * n + i + 1, ((a + 1) % m) * n + i + 1, ((a + 1) % m) * n + i) for a in range(m) for i in range(n - 1)] + [tuple(k * n for k in range(m)), tuple(k * n + n - 1 for k in range(m))], mat)
side = [(.3, F + .1), (.7, fz(.7, .8) + .1), (1.02, fz(1.02, .8) + .09), (1.17, F - .07), (1.25, F - .16), (1.285, F - .31), (1.29, F - .6)]
path = [(-x, z) for x, z in side[::-1]] + [(-.22, F + .07), (-.1, F + .07), (.1, F + .07), (.22, F + .07)] + side
bumper(path, .55, .78, .08, 'dash')
bumper([(x, z + .006) for x, z in path], .752, .768, .02, 'black'); bumper([(x, z + .006) for x, z in path], .562, .578, .02, 'black')
o = box(0, .665, F + .088, .29, .1, .02, 'dash', .03, edges=2, seg=5); box(0, .665, F + .095, .25, .07, .016, 'black', .026, edges=2, seg=5)
for s in (1, -1):
    tube([(s * .7, .57, F - .02), (s * .7, .47, F + .0), (s * .715, .435, F + .015), (s * .75, .42, F + .02), (s * 1.03, .42, F - .04), (s * 1.07, .435, F - .05), (s * 1.085, .47, F - .06), (s * 1.085, .57, F - .08)], .016, 'black', 10)
    for y in (.72, .61): lathe([(0, .014), (.008, .013), (.01, .001)], 'black', 8, (s * .55, y, fz(.55, .8) + .12), 'z')
    tube([(s * .42, .62, F - .15), (s * .42, .55, F - .5), (s * .42, .62, F - .9)], .035, 'black', 8); tube([(s * .62, .6, F - .2), (s * .4, .42, F - .3)], .02, 'black', 8)  # bumper stays
tube([(-.42, .42, F - .3), (.42, .42, F - .3)], .026, 'black', 10); box(0, .74, F - .1, 1.9, .1, .05, 'black')
# Roof lip: a rolled gutter that overhangs the windscreen and wraps round the corners
def hz(x): d = max(0, abs(x) - W + R); return fz(x, 2.8) - R + math.sqrt(max(0, R * R - d * d))
lip = [(x, hz(x)) for x in [-W + .004, -1.235, -1.2, -1.14, -1.06, -.95] + [i * .19 for i in range(-4, 5)] + [.95, 1.06, 1.14, 1.2, 1.235, W - .004]]; lip = [(-W, F - .6)] + lip + [(W, F - .6)]
bumper([(x * 1.006, z + .006) for x, z in lip], 2.785, 2.825, .012, 'red'); bumper([(x * 1.008, z + .008) for x, z in lip], 2.768, 2.786, .012, 'red')
for s in (1, -1):
    tube([(s * (W + .004), .56, B + .08), (s * (W + .004), .56, -.68)], .012, 'black', 6); tube([(s * (W + .004), .56, .66), (s * (W + .004), .56, 4.55 if s > 0 else 5.5)], .012, 'black', 6)
    for z in (0, AXLE):
        tube([(s * (W + .004), y, z + a) for a, y in ARCH[1:-1]], .014, 'black', 6)
        inn = [(z + a * .97, .5 + (y - .5) * .96) for a, y in ARCH]; prism([(z + a, y) for a, y in ARCH] + inn[::-1], s * .8, s * (W - .01), 'under')
        box(s * 1.02, .36, z - .66, .44, .6, .018, 'rubber')  # ribbed mudflap
        for k in range(5): box(s * 1.02, .13 + k * .11, z - .672, .43, .012, .012, 'black')

# ---- Sides, rear, roof
def seam(s, z0, z1, y0, y1):
    for a, b in (((y0, z0), (y1, z0)), ((y1, z0), (y1, z1)), ((y1, z1), (y0, z1)), ((y0, z1), (y0, z0))): tube([(s * (W + .001), *a), (s * (W + .001), *b)], .005, 'black', 4)
for z in (1.2, 2.5): seam(-1, z, z + 1.2, .6, .84); seam(1, z, z + 1.2, .6, .84)
for z in (1.3, 2.3, 2.6, 3.6):
    for s in (1, -1): box(s * (W + .004), .72, z, .012, .06, .03, 'chrome', .004)
seam(-1, 6.08, 6.95, 1.08, 2.68); box(-W - .012, 1.36, 6.2, .03, .03, .14, 'chrome', .008)  # driver's door
for y in (1.2, 1.62, 2.45): lathe([(-.05, .014), (.05, .014)], 'black', 8, (0, 0, 0)).data.transform(Matrix.Translation(V(-W - .008, y, 6.96)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
tube([(-W - .005, 1.2, 6.02), (-W - .05, 1.22, 6.02), (-W - .05, 1.6, 6.02), (-W - .005, 1.62, 6.02)], .011, 'chrome', 8); tube([(W + .005, 1.45, 5.62), (W + .045, 1.47, 5.62), (W + .045, 1.72, 5.62), (W + .005, 1.74, 5.62)], .011, 'chrome', 8)
tube([(W + .006, y, z) for y, z in rr(.69, .76, 4.05, 4.19, .025)], .009, 'red', 6, closed=True); tube([(W + .004, .98, 3.95), (W + .004, .98, 4.45)], .009, 'red', 8)
for k in range(13): box(W + .008, .975, 3.96 + k * .04, .02, .03, .022, 'red', .004)
for s in (1, -1):
    lo, lt = sorted((s * .66, s * 1.1)), ('lampLeft' if s > 0 else 'lampRight')
    box(s * .88, .79, B - .01, .47, .15, .05, 'black', .015)
    for k, m, w in ((.165, lt, .11), (.06, 'lampBrake', .1), (-.045, 'lampReverse', .1), (-.155, 'lampTail', .11)): box(s * (.88 + k), .79, B - .035, w - .004, .115, .05, m, .014)
    for rad, o, m in ((.05, 0, 'black'), (.042, -.012, 'lampTail')): lathe([(o, rad), (o - .012, rad), (o - .018, rad * .7), (o - .02, .001)], m, 20, (s * 1.16, 1.0, B), 'z')
    tube([(s * .3, .98, B + .01), (s * .3, .98, B - .045), (s * .3, .94, B - .065), (s * .3, .89, B - .05), (s * .3, .88, B - .02)], .014, 'black', 8); box(s * .3, .94, B - .005, .04, .14, .012, 'black', .004)
    for z in (1.5, 4.2): box(s * (W + .005), .9, z, .02, .04, .09, lt, .006)
    tube([(s * 1.03, .62, B - .002), (s * 1.03, 1.7, B - .002)], .0045, 'black', 4); box(s * 1.215, 1.15, B - .004, .03, 1.05, .01, 'red', .003)
box(0, .6, B - .07, 2.54, .13, .11, 'yellow', .012); box(.46, .6, B - .125, .36, .15, .04, 'black', .008); box(0, .69, B - .04, 2.5, .03, .07, 'red', .006)
T = [Vector((-1.06, 1.18)), Vector((-.62, 1.18)), Vector((-.84, 1.58))]; ct = sum(T, Vector((0, 0))) / 3; n3 = T + [ct + (q - ct) * .62 for q in T]
make('tri', [(q.x, q.y, B - z) for z in (.001, .014) for q in n3], [(i + 6, (i + 1) % 3 + 6, (i + 1) % 3 + 9, i + 9) for i in range(3)] + [(i, (i + 1) % 3, (i + 1) % 3 + 6, i + 6) for i in range(3)] + [(i + 3, (i + 1) % 3 + 3, (i + 1) % 3 + 9, i + 9) for i in range(3)], 'lampTail')
tube([(0, .68, B - .002), (0, 2.68, B - .002)], .005, 'black', 4); box(0, 1.69, B - .006, 2.4, .022, .012, 'black'); box(0, 1.2, B - .001, 2.3, .003, .004, 'black')
# Rivet rows and panel joints
RS = 6 if FULL else 3
def rivets(pts, r=.0075, mat='black'):
    vs, fs = [], []
    for p, nrm in pts:
        p, nrm = Vector(p), Vector(nrm); u = nrm.orthogonal().normalized(); v = nrm.cross(u); k = len(vs)
        vs += [tuple(p + (u * math.cos(a) + v * math.sin(a)) * r) for a in [math.tau * i / RS for i in range(RS)]] + [tuple(p + nrm * r * .7)]
        fs += [(k + i, k + (i + 1) % RS, k + RS) for i in range(RS)]
    make('rivets', vs, fs, mat)
rv = []
for s in (1, -1):
    z = B + .25
    while z < F - .3:
        if not (s > 0 and DOOR[0] < z < DOOR[1]): rv += [((s * (W + .0005), 2.675, z), (s, 0, 0)), ((s * (W + .0005), 1.69, z), (s, 0, 0))]
        z += .09
    for a, b in (LEFT if s > 0 else RIGHT):
        z = b + .07
        if s > 0 and z > DOOR[0] - .05: continue
        tube([(s * (W + .0005), .56, z), (s * (W + .0005), 1.65, z)], .004, 'black', 4); box(s * (W + .003), 2.14, z, .01, .96, .05, 'band', .003); rv += [((s * (W + .008), 1.75 + k * .11, z), (s, 0, 0)) for k in range(8)]
    box(s * (W + .008), 2.655, (B + F) / 2 - .1, .02, .018, F - B - .7, 'alu', .004); box(s * (W + .004), 1.665, (B + (DOOR[0] if s > 0 else 6.0)) / 2, .012, .02, (DOOR[0] if s > 0 else 6.0) - B - .2, 'black')
rv += [((-1.1 + i * .08, y, B - .0005), (0, 0, -1)) for i in range(28) for y in (2.675,)] + [((s * 1.215, .7 + i * .07, B - .009), (0, 0, -1)) for s in (1, -1) for i in range(14)]
rivets(rv)
def over(x):  # height of the roof skin at x
    a = abs(x); return TOP + .12 * (1 - (x / W) ** 2) if a <= W - R else TOP - R + math.sqrt(max(0, R * R - (a - W + R) ** 2)) + .12 * max(0, math.sqrt(max(0, R * R - (a - W + R) ** 2)) / R - .04) * (1 - (x / W) ** 2)
for z in (-2.3, -.1, 2.1, 4.3, 6.3): tube([(x, over(x) + .001, z) for x in (-1.245, -1.22, -1.17, -1.1, -.99, -.7, -.35, 0, .35, .7, .99, 1.1, 1.17, 1.22, 1.245)], .005, 'red', 4)
RK0, RK1, RY = -2.1, .75, 3.19  # roof carrier: square posts, ribbed sheet floor
for x in (.62, .3): tube([(x, .66, B - .1), (x, 2.8, B - .1), (x, 2.98, B - .06), (x, 3.1, B + .05), (x, 3.17, B + .22), (x, 3.18, B + .4), (x, RY, RK0)], .019, 'pole')
for i in range(8): tube([(.62, .86 + i * .27, B - .1), (.3, .86 + i * .27, B - .1)], .014, 'pole', 8)
for i in range(5): tube([(.62, 3.18, B + .28 + i * .25), (.3, 3.18, B + .28 + i * .25)], .014, 'pole', 8)
for x in (-.45, -.85): tube([(x, 2.74, B - .03), (x, 2.95, B - .04), (x, 3.08, B + .04), (x, 3.15, B + .2), (x, 3.17, RK0)], .014, 'pole', 8)
box(-.65, 2.73, B - .05, .58, .025, .11, 'black', .006); box(-.65, 3.17, B + .85, .5, .018, 1.0, 'mesh')
nr = 66 if FULL else 20; xs = [-.92 + 1.84 * i / nr for i in range(nr + 1)]; make('sheet', [(x, RY + (.014 if i % 2 else 0), z) for z in (RK0 + .03, RK1 - .03) for i, x in enumerate(xs)] + [(x, RY - .012, z) for z in (RK0 + .03, RK1 - .03) for x in (-.92, .92)], [(i, i + 1, nr + 2 + i, nr + 1 + i) for i in range(nr)] + [(2 * nr + 2, 2 * nr + 3, 2 * nr + 5, 2 * nr + 4)], 'mesh', smooth=0)
for s in (1, -1): box(s * .945, RY, (RK0 + RK1) / 2, .035, .06, RK1 - RK0 + .035, 'pole', .004)
for z in (RK0, RK1): box(0, RY, z, 1.9, .06, .035, 'pole', .004)
for y in (RY + .17, RY + .34):
    for s in (1, -1): box(s * .945, y, (RK0 + RK1) / 2, .024, .03, RK1 - RK0 + .03, 'pole', .003)
    for z in (RK0, RK1): box(0, y, z, 1.9, .03, .024, 'pole', .003)
for i in range(4):
    z = RK0 + i * (RK1 - RK0) / 3
    for s in (1, -1): box(s * .945, RY + .17, z, .045, .36, .045, 'pole', .004); box(s * 1.01, RY - .045, z, .2, .04, .05, 'pole', .005); box(s * 1.09, RY - .1, z, .04, .12, .06, 'pole', .005)
for x in (-.32, .32):
    for z in (RK0, RK1): box(x, RY + .17, z, .035, .34, .035, 'pole', .004)
for z in (RK0 + .95, RK0 + 1.6): tube([(.98, RY - .01, z), (1.06, 3.12, z), (1.15, 3.0, z), (1.225, 2.88, z), (1.265, 2.75, z), (1.26, 2.66, z)], .016, 'pole', 8); box(W + .008, 2.66, z, .03, .05, .06, 'pole', .006)
for x, y in ((1.06, 3.12), (1.15, 3.0), (1.225, 2.88), (1.265, 2.76)): tube([(x, y, RK0 + .95), (x, y, RK0 + 1.6)], .012, 'pole', 8)
# ---- Chassis: rails, cross members, springs, axles, tanks, exhaust
for s in (1, -1):
    for y in (.72, .9): box(s * .44, y, 1.85, .1, .014, 10.3, 'black')
    box(s * .485, .81, 1.85, .014, .18, 10.3, 'black')
    for z in (0, AXLE):
        for i in range(6):
            L = .68 - i * .1; arc = [(-1, .1), (-.66, .044), (-.33, .011), (0, 0), (.33, .011), (.66, .044), (1, .1)]
            top = [(z + t * L, .555 + y * (L / .68) ** 2 - i * .014) for t, y in arc]; prism(top + [(a, b - .012) for a, b in top[::-1]], s * .56 - .035, s * .56 + .035, 'pole')
        for d in (-.68, .68): box(s * .56, .7, z + d, .05, .16, .06, 'black', .01)
        for d in (-.05, .05): tube([(s * .6, .44, z + d), (s * .6, .6, z + d), (s * .52, .6, z + d), (s * .52, .44, z + d)], .01, 'chrome', 6, closed=True)
        tube([(s * .5, .46, z + .1), (s * .47, .84, z + .22)], .03, 'black', 10)
for z in (-3.2, -2.5, -1.8, -1.1, -.5, .6, 1.4, 2.2, 3.0, 3.8, 4.6, 5.4): box(0, .81, z, .96, .12, .06, 'black', .008)
for z in (-2.9, -1.6, 1.0, 2.6, 4.2):  # floor bearers
    box(0, .945, z, 2.36, .06, .05, 'under')
tube([(-.95, TYRE, 0), (-.3, TYRE, 0), (.3, TYRE, 0), (.95, TYRE, 0)], .075, 'black', 14); lathe([(-.3, .08), (-.24, .11), (-.16, .185), (-.07, .225), (.07, .225), (.16, .185), (.24, .11), (.3, .08)], 'black', 24, (0, TYRE, 0))
box(0, .44, AXLE, 1.7, .09, .09, 'black', .02); tube([(-.85, .44, AXLE - .2), (.85, .44, AXLE - .2)], .018, 'pole', 8)
tube([(0, .52, .2), (0, .66, 2.9)], .05, 'black', 12); tube([(0, .67, 3.0), (0, .7, 5.3)], .05, 'black', 12); lathe([(-.07, .09), (.07, .09)], 'black', 16, (0, .66, 2.95), 'z')
box(0, .78, 6.15, .52, .5, 1.4, 'black', .04); lathe([(-.5, .17), (-.46, .19), (.46, .19), (.5, .17), (.5, .001)], 'black', 24, (0, 0, 0)).data.transform(Matrix.Translation(V(-.85, .72, 3.0)) @ Matrix.Rotation(math.pi / 2, 4, 'Z'))
for z in (1.3, 1.95): lathe([(-.26, .001), (-.25, .1), (-.22, .125), (.22, .125), (.25, .1), (.26, .001)], 'pole', 18, (.8, .78, z), 'z')
tube([(-.3, .62, 5.6), (-.34, .58, 4.6), (-.34, .58, 3.9)], .035, 'pole', 10); lathe([(-.4, .03), (-.38, .1), (.38, .1), (.4, .03)], 'pole', 18, (-.34, .58, 3.5), 'z'); tube([(-.34, .58, 3.1), (-.34, .58, 1.0), (-.36, .84, .3), (-.36, .84, -.6), (-.34, .58, -1.0), (-.34, .55, -3.45)], .035, 'pole', 10)
for s in (1, -1):  # mirrors: level at the front corners, on a squared loop with flat arms. The game adds the reflective faces
    z, y0, y1, x1, c = 6.96, 1.68, 2.42, s * 1.515, .05
    bend = lambda yc, d: [(x1 - s * c * (1 - math.sin(k * math.pi / 8)), yc + d * c * (1 - math.cos(k * math.pi / 8)), z + .05) for k in range(5)]
    tube([(s * (W - .01), y1, z + .05), *bend(y1, -1), *bend(y0, 1)[::-1], (s * (W - .01), y0, z + .05)], .012, 'black', 12)
    for y in (y0, y1): box(s * (W + .008), y, z + .05, .02, .08, .07, 'black', .008); [lathe([(0, .008), (s * .006, .007), (s * .008, .001)], 'chrome', 6, (s * (W + .018), y + d, z + .05)) for d in (-.027, .027)]
    q = dict(ry=s * .2)  # turned towards the driver
    box(s * 1.47, 2.07, z, .175, .375, .034, 'dash', .013, seg=3, **q); box(s * 1.473, 2.07, z + .026, .145, .335, .05, 'dash', .024, seg=3, **q)
    for y in (1.99, 2.15): box(s * 1.505, y, z + .05, .05, .03, .04, 'black', .006)  # clamps

zc0 = sum(DOOR) / 2
# ---- Inside: two-seat benches, rails, straps
def seat(x, z, w=.215, cover=.105, y=0):  # reclined coach seat, head cloth over the top
    q = lambda pts, a, mat, soft: prism([(z + u, y + v) for u, v in pts], x - a, x + a, mat, soft=soft)
    q([(-.26, 1.44), (-.3, 1.37), (-.22, 1.31), (.16, 1.31), (.25, 1.37), (.26, 1.43)], w - .012, 'back', .018)
    q([(-.26, 1.43), (-.25, 1.55), (-.1, 1.545), (.1, 1.56), (.24, 1.59), (.31, 1.565), (.32, 1.48), (.26, 1.42)], w, 'fabric', .028)
    q([(-.15, 1.47), (-.185, 1.64), (-.205, 1.78), (-.255, 1.95), (-.3, 2.08), (-.31, 2.2), (-.345, 2.26), (-.41, 2.25), (-.435, 2.14), (-.4, 1.95), (-.335, 1.7), (-.29, 1.47)], w - .004, 'fabric', .03)
    q([(-.262, 2.0), (-.29, 2.08), (-.3, 2.2), (-.338, 2.27), (-.415, 2.26), (-.446, 2.14), (-.436, 2.08), (-.41, 2.09), (-.4, 2.2), (-.34, 2.21), (-.32, 2.08), (-.3, 2.0)], cover, 'headrest', .006)
def arm(x, z, y=0):
    prism([(z + u, y + v) for u, v in ((-.27, 1.66), (-.26, 1.715), (.1, 1.745), (.135, 1.725), (.13, 1.7), (-.2, 1.66))], x - .022, x + .022, 'headrest', soft=.01)
    box(x, y + 1.735, z - .07, .026, .008, .32, 'sky', .003, rx=-.083); tube([(x - .027, y + 1.685, z - .235), (x + .027, y + 1.685, z - .235)], .022, 'black', 12)
    box(x, y + 1.54, z - .25, .02, .3, .06, 'back', .006, rx=-.12)
def bench(x, z):  # two seats on one black frame
    s = 1 if x > 0 else -1
    for d in (-.222, .222):
        seat(x + d, z); box(x + d, 1.665, z - .345, .3, .2, .02, 'mesh', .004, rx=-.225)
        for v in (-.1, .1): box(x + d, 1.665 + v, z - .35 - v * .225, .31, .012, .024, 'back', .003, rx=-.225)
    arm(x - s * .458, z); arm(x, z)
    for v in (-.14, .14): box(x, 1.295, z + v, .84, .035, .04, 'black', .005)
    for d in (-.28, .28):
        for v in (-.14, .14): box(x + d, 1.19, z + v, .036, .2, .036, 'black', .005)
        box(x + d, FLOOR + .012, z, .07, .018, .4, 'black', .004)
SEATL = [B + .55 + i * .91 for i in range(8)]; SEATR = [B + .55 + i * .93 for i in range(9)]
for z in SEATL: bench(.74, z)
for z in SEATR: bench(-.74, z)
for s in (1, -1):  # overhead racks: woven floor, metal edge, hangers and cross ribs
    z1 = 4.3 if s > 0 else 5.5; zm, L = (B + .1 + z1) / 2, z1 - B - .1
    box(s * .98, 2.68, zm, .44, .012, L, 'mesh', rz=s * .12); box(s * .765, 2.69, zm, .016, .09, L, 'olive'); box(s * .758, 2.722, zm, .022, .014, L, 'chrome', .003); box(s * .758, 2.66, zm, .022, .014, L, 'chrome', .003)
    k = B + .5
    while k < z1:
        tube([(s * 1.2, 2.705, k), (s * .77, 2.655, k)], .01, 'chrome', 6); tube([(s * .762, 2.66, k), (s * .762, 2.95, k)], .01, 'chrome', 8); k += .9
    tube([(s * .69, 2.9, B + .3), (s * .69, 2.9, z1 - .05)], .014, 'chrome', 10)  # rail along the rack on black brackets
    for k in range(int((z1 - B) / .7)): box(s * .69, 2.94, B + .5 + k * .7, .035, .11, .04, 'black', .005)
tube([(.3, 2.84, B + .3), (.3, 2.84, 5.4)], .016, 'bronze', 10)
for k in range(7): z = B + .6 + k * 1.3; tube([(.3, 2.84, z), (.3, 3.04, z)], .01, 'bronze', 8); lathe([(-.03, .024), (.03, .024)], 'chrome', 12, (.3, 2.84, z), 'z')
for k in range(13):  # hanging straps
    z = B + .95 + k * .62; x = .3
    tube([(x, 2.84, z), (x, 2.72, z)], .012, 'strap', 6); box(x, 2.74, z, .03, .04, .016, 'black', .004)
    tube([(x, 2.72, z), (x + .03, 2.66, z), (x + .05, 2.58, z), (x + .035, 2.53, z), (x - .035, 2.53, z), (x - .05, 2.58, z), (x - .03, 2.66, z)], .009, 'strap', 6, closed=True)
for x, z in ((.3, 4.45), (.3, 1.4), (.3, -1.2)):
    tube([(x, FLOOR, z), (x, 3.03, z)], .026, 'bronze', 14); lathe([(0, .05), (.012, .05), (.02, .03)], 'chrome', 16, (0, 0, 0)).data.transform(Matrix.Translation(V(x, FLOOR, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'))
tube([(.72, FLOOR, 4.5), (.72, 1.78, 4.5), (.74, 1.84, 4.5), (.8, 1.86, 4.5), (1.18, 1.86, 4.5)], .021, 'olive', 12); tube([(.72, 1.58, 4.5), (1.18, 1.58, 4.5)], .018, 'olive', 10)
zs = [B + .15 + i * 1.13 for i in range(8)]  # bell rope, sagging between its eyes
tube([(1.165, 2.665 - .075 * (1 - (2 * t / 6 - 1) ** 2), a + (1.13) * t / 6) for a in zs[:-1] for t in range(6)], .006, 'rubber', 6)
for z in zs[:-1]: lathe([(-.012, .018), (.012, .018)], 'chrome', 10, (1.17, 2.665, z), 'z')
arc = lambda r: [(-r * math.cos(k * math.pi / 14), -r * math.sin(k * math.pi / 14)) for k in range(15)]
for x in (.5, -.5):  # half-round polished lamps flat on the ceiling, painted end caps
    y = over(x) - .05; tilt = math.atan(.24 * x / W ** 2)  # follows the roof curve
    for z in (-2.6, -1.0, .6, 2.2, 3.8):
        for r, z0, z1, m in ((.07, -.13, .13, 'lamp'), (.076, -.15, -.13, 'olive'), (.076, .13, .15, 'olive')):
            o = arc(r); n = len(o); vs = [(x + a * math.cos(tilt) + b * math.sin(tilt), y - a * math.sin(tilt) + b * math.cos(tilt) + .004, z + q) for q in (z0, z1) for a, b in o]
            make('lamp', vs, [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))], m)
for s in (1, -1):  # wall ribs between the windows, and the kick rail
    for a, b in (LEFT[:6] if s > 0 else RIGHT[:7]): box(s * (W - .062), 1.9, b + .07, .022, 1.56, .07, 'olive', .006)
rv = []
for s in (1, -1):
    z1 = DOOR[0] if s > 0 else 5.5
    for y, h in ((1.24, .02), (1.56, .024)): box(s * (W - .058), y, (B + z1) / 2, .016, h, z1 - B - .1, 'olive', .005)
    for a, b in (LEFT[:6] if s > 0 else RIGHT[:7]): rv += [((s * (W - .074), 1.2 + k * .12, b + .07 + e), (-s, 0, 0)) for k in range(12) for e in (-.022, .022)]
    for a, b in (LEFT if s > 0 else RIGHT): rv += [((s * (W - .051), y, a + (b - a) * (k + .5) / 7), (-s, 0, 0)) for k in range(7) for y in (2.445, 1.66)]
for i in range(8): z = B + .15 + i * 1.13; tube([(x, over(x) - .056, z) for x in (-1.12, -1.0, -.7, -.35, 0, .35, .7, 1.0, 1.12)], .013, 'olive', 6)  # roof hoops
for i in range(8): z = B + .15 + i * 1.13; rv += [((x, over(x) - .069, z), (0, -1, 0)) for x in (-.95, -.75, -.55, -.35, -.15, .15, .35, .55, .75, .95)]
rivets(rv, .007, 'olive')
# Bulkhead between cab and saloon: wide window behind the driver, door in the middle, panel by the entrance
Z = 5.58
def bulk(x0, x1, wx0, wx1, y0, y1):
    box((x0 + x1) / 2, (FLOOR + y0) / 2, Z, x1 - x0, y0 - FLOOR, .03, 'lining'); box((x0 + x1) / 2, (y1 + 2.72) / 2, Z, x1 - x0, 2.72 - y1, .03, 'lining'); a, b = max(x0, -1.03), min(x1, 1.03); box((a + b) / 2, 2.815, Z, b - a, .21, .03, 'lining')  # stays inside the rounded roof
    for a, b in ((x0, wx0), (wx1, x1)): box((a + b) / 2, (y0 + y1) / 2, Z, b - a, y1 - y0, .03, 'lining')
    for a, b, q in ((wx0, y0, 0), (wx1, y0, 1), (wx1, y1, 2), (wx0, y1, 3)):  # corner fillets
        u, v = (1 if q in (0, 3) else -1), (1 if q < 2 else -1); c = [(a, b)] + [(a + u * .08 * (1 - math.sin(k * math.pi / 8)), b + v * .08 * (1 - math.cos(k * math.pi / 8))) for k in range(5)]; m = len(c)
        make('fillet', [(x, y, Z + d) for d in (-.015, .015) for x, y in c], [tuple(range(m)), tuple(range(m, 2 * m))] + [(i, (i + 1) % m, m + (i + 1) % m, m + i) for i in range(m)], 'lining')
    for d in (-.017, .017): tube([(a, b, Z + d) for a, b in rr(wx0, wx1, y0, y1, .08)], .016, 'back', 6, closed=True)
    pane([(wx0, y0, Z), (wx1, y0, Z), (wx1, y1, Z), (wx0, y1, Z)])
    for y in (1.63, 2.57): box((x0 + x1) / 2, y, Z - .018, x1 - x0, .025, .012, 'olive', .003)
bulk(-1.2, -.16, -1.1, -.28, 1.7, 2.4); bulk(-.13, .42, -.02, .3, 1.7, 2.45); bulk(.45, 1.2, .56, 1.0, 1.7, 2.45)
for x in (-.82, -.56): box(x, 2.05, Z, .014, .7, .014, 'black')
for x in (-.145, .435): box(x, 2.0, Z - .02, .035, 1.85, .03, 'olive', .004)
lathe([(0, .02), (-.03, .02), (-.035, .001)], 'chrome', 12, (.05, 1.52, Z - .016), 'z'); tube([(.05, 1.52, Z - .045), (-.05, 1.515, Z - .05)], .01, 'chrome', 8)
tube([(.56, 1.26, Z - .02), (.58, 1.28, Z - .06), (1.0, 1.54, Z - .06), (1.02, 1.55, Z - .02)], .017, 'olive', 10)
for x, y in ((.56, 1.26), (1.02, 1.55)): lathe([(0, .03), (-.012, .028), (-.05, .026), (-.07, .012), (-.072, .001)], 'black', 12, (x, y, Z - .015), 'z')
# Entrance: metal treads, yellow risers and side walls, one riser left red
for x, y, w in ((1.11, .6, .24), (.96, .76, .2), (.82, .92, .18)): box(x, y, zc0, w, .03, .92, 'tread', .005); box(x + w / 2, y - .003, zc0, .012, .04, .92, 'chrome', .003)
for x, y, h, m in ((.99, .68, .16, 'yellow'), (.86, .84, .16, 'red'), (.73, 1.0, .18, 'yellow')): box(x, y, zc0, .015, h, .92, m)
for z in DOOR: box(.98, .84, z, .5, .5, .02, 'yellow')
box(.9, 1.21, DOOR[1] + .018, .56, .26, .012, 'yellow'); box(.74, FLOOR + .006, zc0, .05, .014, .92, 'chrome', .003)
lathe([(0, .055), (.02, .055), (.05, .04), (.065, .001)], 'chrome', 16, (1.0, 2.84, Z - .1), 'z'); tube([(1.0, 2.82, Z - .1), (1.02, 2.72, Z - .08), (1.1, 2.66, Z - .12), (1.165, 2.665, 4.41)], .006, 'rubber', 6)  # call buzzer and its cable
# ---- Cab
def soft(x, y, z, w, h, d, mat, rx=0): box(x, y, z, w, h, d, mat, .035, rx=rx, edges=1, seg=4)
prism([(5.9, 1.1), (5.9, 1.22), (6.22, 1.25), (6.26, 1.37), (6.5, 1.4), (6.54, 1.53), (7.0, 1.6), (7.1, 1.57), (7.1, 1.1)], -.3, .56, 'rexine', soft=.016)  # stepped engine cover
soft(.15, 1.577, 6.79, .68, .024, .26, 'rexine', -.15); tube([(x, 1.592 + (z - 6.79) * .152, z) for x, z in rr(-.17, .47, 6.665, 6.915, .035)], .006, 'pole', 6, closed=True)
tube([(.15 + .075 * math.cos(a), 1.598 + .075 * math.sin(a) * .15, 6.79 + .075 * math.sin(a)) for a in [math.tau * k / 24 for k in range(24)]], .006, 'chrome', 6, closed=True); tube([(.15 - a, 1.598 + b * .15, 6.79 + b) for a, b in GHAT], .006, 'chrome', 6)
for x in (-.16, .44):  # bonnet catches
    box(x, 1.545, 6.58, .085, .014, .1, 'pole', .004, rx=-.15); box(x, 1.475, 6.505, .05, .11, .012, 'pole'); box(x, 1.4, 6.44, .1, .014, .11, 'pole', .004, rx=-.1)
    lathe([(-.05, .012), (.05, .012)], 'chrome', 10, (x, 1.535, 6.525))
    for zz, yy in ((6.59, 1.555), (6.45, 1.412)):
        for d in (-.025, .025): lathe([(0, .013), (.01, .013), (.01, .001)], 'chrome', 6, (0, 0, 0)).data.transform(Matrix.Translation(V(x + d, yy, zz)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'))
# Conductor's corner: wheel-arch hump, reclined patterned seat, rack overhead, framed route board
CX = .86
prism([(6.2 - .58 * math.cos(k * math.pi / 14), 1.09 + .15 * math.sin(k * math.pi / 14)) for k in range(15)], .58, 1.2, 'olive', soft=.01)
for k in (4, 6, 8, 10): box(CX, 1.092 + .15 * math.sin(k * math.pi / 14), 6.2 - .58 * math.cos(k * math.pi / 14), .5, .012, .018, 'olive', .004)
for s in (1, -1): box(CX + s * .13, 1.255, 6.08, .04, .05, .36, 'black', .005); box(CX + s * .13, 1.29, 6.08, .055, .03, .42, 'back', .005)
seat(CX, 6.1, .24, .215)
for s in (1, -1): arm(CX + s * .27, 6.1)
tube([(CX - .24, 1.36, 6.1), (CX - .29, 1.37, 6.14), (CX - .29, 1.38, 6.24)], .009, 'black', 8)  # recline lever
box(.98, 2.68, 6.25, .42, .012, 1.24, 'mesh', rz=.12); box(.765, 2.69, 6.25, .016, .07, 1.24, 'olive', .004); box(.98, 2.69, 6.87, .42, .07, .016, 'olive', .004); box(.757, 2.728, 6.25, .024, .014, 1.24, 'chrome', .003)
for z in (5.75, 6.25, 6.75): tube([(1.19, 2.7, z), (.77, 2.655, z)], .008, 'chrome', 6); tube([(.762, 2.66, z), (.762, 2.95, z)], .01, 'chrome', 8)
box(W - .062, 1.6, 6.6, .018, .035, 1.2, 'olive', .004); rivets([((W - .073, 1.6, 6.05 + k * .08), (-1, 0, 0)) for k in range(15)], .007, 'olive')
for k in range(5): box(.66 + k * .1, 1.4, 7.108, .05, .4, .016, 'olive', .006)  # pressed ribs below the ledge
for dy in (-.15, .15): box(.46, 2.5 + dy, F - .265 - dy * .09, .96, .03, .06, 'alu', .004, rx=.09)
for dx in (-.465, .465): box(.46 + dx, 2.5, F - .265, .03, .33, .06, 'alu', .004, rx=.09); box(.46 + dx, 2.79, F - .3, .035, .29, .012, 'alu', .003)
tube([(.1, 2.66, F - .29), (.05, 2.76, F - .33), (-.1, 2.9, F - .5)], .008, 'rubber', 6)
# Bulkhead door handle on the cab side
lathe([(0, .03), (.014, .028), (.016, .001)], 'chrome', 14, (-.06, 1.56, Z + .015), 'z'); tube([(-.06, 1.56, Z + .02), (-.06, 1.56, Z + .07), (-.06, 1.44, Z + .075)], .011, 'chrome', 10)
# Ledge under the windscreen: red tray, green rail, junction box
make('shelf', [(x, y, z - (.1 if abs(x) > 1 else 0)) for y in (1.64, 1.67) for x, z in ((-1.18, 7.1), (1.18, 7.1), (1.18, 7.43), (.6, 7.45), (-.6, 7.45), (-1.18, 7.43))], [tuple(range(6)), tuple(range(6, 12))] + [(i, (i + 1) % 6, 6 + (i + 1) % 6, 6 + i) for i in range(6)], 'white')
box(.3, 1.66, 7.09, 1.76, .06, .045, 'lining', .01); box(0, 1.38, 7.13, 2.36, .56, .03, 'lining'); across(1.7, .05, .03, 'white', -.13, .95)
box(.22, 1.72, 7.2, .3, .1, .15, 'dash', .012); box(.22, 1.775, 7.2, .2, .012, .1, 'dash', .005)
for x in (.11, .33): lathe([(0, .012), (.03, .012), (.032, .001)], 'chrome', 10, (0, 0, 0)).data.transform(Matrix.Translation(V(x, 1.765, 7.15)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'))
tube([(.08, 1.7, 7.16), (-.1, 1.72, 7.13), (-.28, 1.7, 7.1), (-.4, 1.72, 7.06)], .008, 'rubber', 6)
box(0, 1.1, 6.3, 2.36, .012, 1.4, 'tread'); box(-.74, 1.19, 7.03, .9, .24, .012, 'tread', rx=.5); box(-.74, 1.42, 7.108, .9, .3, .012, 'olive')
# Instrument housing. Its face is a plane through (-.72, 1.694, 6.816) leaning forward; on() places things on that plane
SN, CS = math.sin(.745), math.cos(.745)
def on(u, v, h=0): return (-.72 - u, 1.694 + v * CS + h * SN, 6.816 + v * SN - h * CS)
def plate(u, v, w, hh, d, mat, h=0, bev=.004, **k): return box(*on(u, v, h), w, hh, d, mat, bev, rx=.745, **k)
def stud(u, v, h0, h1, rad, mat, seg=14): return tube([on(u, v, h0), on(u, v, h1)], rad, mat, seg)
prism([(6.69, 1.53), (6.72, 1.585), (6.9, 1.78), (7.02, 1.82), (7.14, 1.66), (7.14, 1.53)], -1.06, -.38, 'dash', soft=.008)
for v, w in ((.155, .72), (-.15, .72)): plate(0, v, w, .034, .075, 'dash', .02, .01)
for u in (-.343, .343): plate(u, 0, .034, .33, .075, 'dash', .02, .01)
box(-.72, 1.868, 6.945, .74, .018, .13, 'dash', .008, rx=-.12)  # eyebrow over the gauges
for u, v in ((.268, .05), (.268, -.045)):  # knurled red knobs
    stud(u, v, 0, .012, .027, 'chrome', 18); stud(u, v, .012, .034, .021, 'knob', 12); stud(u, v, .034, .04, .015, 'knob', 12)
    for k in range(12): a = k * math.tau / 12; stud(u + .021 * math.cos(a), v + .021 * math.sin(a), .014, .033, .003, 'knob', 4)
for u, w in ((-.205, .27), (.215, .25)):  # perforated lower panels either side of the column
    plate(u, -.235, w, .13, .06, 'dash', -.005, .008); plate(u, -.235, w - .03, .1, .004, 'perf', .027, 0)
for k in range(4): plate(-.27 + k * .042, -.2, .036, .034, .018, 'headrest', .032, .005); plate(-.27 + k * .042, -.2, .03, .004, .004, 'black', .043, 0)
for u, v in ((-.33, .16), (.33, .16), (-.33, -.155), (.33, -.155)): stud(u, v, .055, .062, .008, 'chrome', 6)
prism([(6.63, 1.47), (6.63, 1.6), (6.7, 1.69), (6.86, 1.69), (6.86, 1.47)], -.37, -.235, 'dash', soft=.007)  # buzzer box with a steel dome
q0, qn = Vector((-.302, 1.648, 6.663)), Vector((0, SN, -CS))
for h0, h1, rad, m in ((0, .006, .052, 'black'), (.006, .016, .044, 'chrome'), (.016, .028, .036, 'chrome'), (.028, .037, .022, 'chrome')): tube([tuple(q0 + qn * h0), tuple(q0 + qn * h1)], rad, m, 20)
for dx in (-.05, .05): tube([tuple(q0 + Vector((dx, -.04, -.036))), tuple(q0 + Vector((dx, -.04, -.036)) + qn * .008)], .006, 'chrome', 6)
# Column: jacket, clamp with bolts, stalk, rubber boot, side rods, foot bracket
ca, cb = Vector((-.72, 1.1, 6.965)), Vector((-.72, 1.735, 6.615)); cl = lambda t: tuple(ca.lerp(cb, t))
tube([cl(0), cl(.3)], .016, 'chrome', 10); tube([cl(.22), cl(1)], .03, 'pole', 16); tube([cl(.86), cl(.99)], .046, 'dash', 18); tube([cl(.7), cl(.755)], .043, 'black', 16)
for k, rad in enumerate((.072, .066, .07, .06, .064, .052, .055, .042)): tube([cl(.24 + k * .026), cl(.262 + k * .026)], rad, 'rubber', 18)
tube([cl(.13), cl(.245)], .05, 'black', 16)
for dx in (-.055, .055):
    a = ca.lerp(cb, .72) + Vector((dx, 0, 0)); tube([tuple(a + Vector((0, -.02, -.03))), tuple(a + Vector((0, .02, .03)))], .013, 'chrome', 8)
    tube([(-.72 + dx * 1.35, 1.22, 7.0), (-.72 + dx * 1.35, 1.5, 6.9)], .01, 'chrome', 10); box(-.72 + dx * 1.35, 1.24, 6.97, .035, .03, .05, 'black', .006)
box(-.72, 1.36, 6.845, .17, .03, .03, 'black', .006)
for k, (rad, n0, n1) in enumerate(((.02, 0, .07), (.016, .07, .13), (.021, .13, .17), (.013, .17, .23))): tube([(-.75 - n0, 1.665 + n0 * .1, 6.64), (-.75 - n1, 1.665 + n1 * .1, 6.64)], rad, 'dash', 12)
for x, hh, mat, rows in ((-.565, .165, 'pole', range(8)), (-.86, .215, 'pedal', (0, 1, 2, 3, 4, 5, 7, 8, 9, 10)), (-.985, .215, 'pedal', (0, 1, 2, 3, 4, 6, 7, 8, 9, 10))):  # clutch, brake, accelerator
    c = Vector((x, 1.13 + hh * .42, 6.6)); up = Vector((0, math.cos(.9), math.sin(.9))); nm = Vector((0, math.sin(.9), -math.cos(.9)))
    box(*c, .078, hh, .012, mat, .016, rx=.9, seg=3, edges=2)
    for k in rows:  # slots with a raised lip
        o = c + up * (-hh / 2 + .02 + k * (hh - .04) / rows[-1]) + nm * .006; box(*o, .054, .0065, .002, 'black', rx=.9)
        tube([tuple(o + Vector((a, 0, 0)) + up * b) for a, b in rr(-.029, .029, -.0045, .0045, .0044, 2)], .0019, mat, 4, closed=True)
    tube([tuple(c - nm * .008), tuple(c - nm * .06 + Vector((0, .05, .06))), (x, 1.34, 6.98)], .011, 'black', 8)
# Gear lever step beside the engine cover: ribs front and back, square frame round the boot
box(-.395, 1.155, 6.27, .2, .13, .62, 'rexine', .012)
for z in (6.02, 6.52): tube([(-.495, 1.222, z), (-.295, 1.222, z)], .014, 'rexine', 12)
for a, b, w, d in ((0, -.088, .186, .014), (0, .088, .186, .014), (-.086, 0, .014, .19), (.086, 0, .014, .19)): box(-.395 + a, 1.224, 6.27 + b, w, .014, d, 'rexine', .004)
# Driver's seat: louvred box, humped frame with a woven strap base, bent shell back with a blue pad
SX = -.76
box(SX, 1.22, 5.92, .41, .25, .42, 'dash', .006)
for k in range(12):
    y = 1.108 + k * .0205; box(SX, y, 6.132, .405, .009, .01, 'dash', .003); box(SX + .207, y, 5.92, .01, .009, .415, 'dash', .003); box(SX - .207, y, 5.92, .01, .009, .415, 'dash', .003)
for k in range(9): box(SX, 1.348, 5.74 + k * .044, .39, .008, .018, 'dash', .002)
for s in (1, -1):
    for z in (5.76, 6.1): box(SX + s * .185, 1.375, z, .024, .07, .024, 'black', .003)
    box(SX + s * .185, 1.352, 5.93, .026, .014, .36, 'black', .003)
hump = lambda z: 1.462 + .026 * math.sin(math.pi * max(0, min(1, (z - 5.7) / .49)))
zs = [5.68 + k * .0525 for k in range(11)]
for s in (1, -1): prism([(z, hump(z) + .004) for z in zs] + [(6.205, 1.405), (5.68, 1.405)], *sorted((SX + s * .222, SX + s * .25)), 'black', soft=.004)
box(SX, 1.436, 6.192, .47, .062, .026, 'black', .005); box(SX, 1.436, 5.692, .47, .062, .026, 'black', .005); box(SX, 1.398, 5.94, .44, .014, .48, 'black', .003)
PX, zz = .049, [5.775 + k * .0407 for k in range(11)]
for k in range(9):  # straps front to back
    x = SX + (k - 4) * PX; vs = [(x + a * .0165, hump(z) + b, z) for z in zz for a, b in ((-1, 0), (1, 0), (1, .005), (-1, .005))]
    make('strap', vs, [(i * 4 + q, i * 4 + (q + 1) % 4, i * 4 + 4 + (q + 1) % 4, i * 4 + 4 + q) for i in range(10) for q in range(4)] + [(0, 1, 2, 3), (40, 41, 42, 43)], 'weave')
    if k < 8:  # cross straps show between them, staggered like brickwork
        for q in range(6):
            z = 5.815 + (q + (k % 2) * .5) * .066
            if z < 6.18: box(x + PX / 2, hump(z) - .002, z, .024, .004, .034, 'weave')
for k in range(7): box(SX, hump(5.72) + .002, 5.716 + k * .0092, .44, .006, .0078, 'weave', .002)  # pleated band at the back
prism([(5.742, 1.46), (5.728, 1.9), (5.672, 2.25), (5.618, 2.25), (5.672, 1.89), (5.686, 1.46)], SX - .235, SX + .235, 'back', soft=.005)
prism([(5.74, 1.5), (5.728, 1.9), (5.68, 2.2), (5.712, 2.19), (5.738, 2.12), (5.764, 1.92), (5.776, 1.6), (5.77, 1.52)], SX - .205, SX + .205, 'hide', soft=.014)
for s in (1, -1):  # hinge plates with a bright bolt
    x = SX + s * .256; prism([(5.655, 1.395), (5.67, 1.5), (5.69, 1.535), (5.725, 1.535), (5.745, 1.5), (5.79, 1.395)], x - .005, x + .005, 'black')
    lathe([(0, .019), (s * .007, .019), (s * .012, .012), (s * .013, .001)], 'lamp', 14, (x + s * .005, 1.5, 5.708))
tube([(SX + .262, 1.405, 5.76), (SX + .285, 1.4, 5.76)], .012, 'lamp', 10); box(SX + .282, 1.372, 5.805, .012, .018, .1, 'black', .003, rx=.6); box(SX + .282, 1.328, 5.868, .03, .03, .07, 'black', .006, rx=.6)  # recline lever
# Parking-brake valve beside the seat: stepped red casting, black lever, air pipes
for k, (w, h) in enumerate(((.19, .27), (.155, .22), (.12, .17))): box(-1.085, 1.3, 5.67 + k * .06, w, h, .055, 'knob', .01)
tube([(-1.085, 1.33, 5.82), (-1.085, 1.33, 5.87)], .034, 'knob', 12); tube([(-1.085, 1.33, 5.87), (-1.085, 1.33, 5.9)], .026, 'knob', 12); tube([(-1.085, 1.3, 5.91), (-1.07, 1.37, 5.93), (-1.05, 1.43, 5.93)], .014, 'black', 10); tube([(-1.05, 1.42, 5.93), (-1.045, 1.47, 5.935)], .022, 'black', 12)
for dx in (-.05, .03): tube([(-1.1 + dx, 1.17, 5.7), (-1.12 + dx, 1.12, 5.8), (-1.14 + dx * .5, 1.115, 6.9)], .01, 'rubber', 8)
prism([(5.62 + .36 * (1 - math.cos(k * math.pi / 10)), 1.09 + .13 * math.sin(k * math.pi / 10)) for k in range(11)], -1.2, -1.0, 'olive')  # wheel-arch hump
lathe([(0, .025), (.02, .025), (.024, .001)], 'chrome', 14, (-W + .052, 1.42, 6.06)); tube([(-W + .08, 1.42, 6.06), (-W + .088, 1.425, 6.2)], .01, 'chrome', 8); tube([(-W + .088, 1.425, 6.2), (-W + .088, 1.426, 6.215)], .015, 'chrome', 10)
box(-W + .075, 2.69, 6.9 - .75, .03, .1, .12, 'white', .004); box(-W + .08, 2.69, 5.85, .03, .09, .26, 'white', .004)
for k in range(5):
    box(-W + .093, 2.66 + k * .015, 6.13, .006, .008, .03, 'knob'); box(-W + .093, 2.66 + k * .015, 6.17, .006, .008, .03, 'knob')
for k in range(9): box(-W + .097, 2.69, 5.74 + k * .027, .005, .07, .006, 'black')
for a, b in ((6.02, 6.95),):  # driver's door from inside: pressed frame, hinges, diagonal brace, pillar trims
    for z in (a, b): box(-W + .062, 1.88, z, .026, 1.54, .045, 'olive', .006)
    for y in (1.13, 2.66): box(-W + .062, y, (a + b) / 2, .026, .045, b - a, 'olive', .006)
    tube([(-W + .065, 1.16, a + .05), (-W + .065, 1.42, b - .06)], .016, 'olive', 6); box(-W + .058, 1.43, (a + b) / 2, .018, .03, b - a - .05, 'olive', .005)
    for y in (1.3, 1.9, 2.5): tube([(-W + .075, y - .045, b + .03), (-W + .075, y + .045, b + .03)], .012, 'chrome', 10); box(-W + .066, y, b - .02, .01, .07, .08, 'chrome', .004)
for s in (1, -1): box(s * (W - .1), 2.1, 7.27, .06, 1.05, .035, 'olive', .01); box(s * (W - .062), 1.6, 7.0, .018, .03, .5, 'olive', .004)
across(2.77, .1, .02, 'red', -.075, .98); across(2.715, .018, .03, 'black', -.09, .98)
for x in (-.98, .98):  # screws round the windscreen frame
    for y in (1.9, 2.05, 2.21, 2.4, 2.59): lathe([(0, .007), (-.006, .006), (-.008, .001)], 'chrome', 8, (x * 1.1 if x else .0, y, fz(x * 1.1, y) - .108), 'z')

# ---- Moving parts keep their own pivot
parts = {}
zc, d = sum(DOOR) / 2, DOOR[1] - DOOR[0]; dx = W - .022; q = []
P = lambda *a, **k: q.append(box(*a, keep=False, **k))
H0, H1, e0, e1 = 1.72, 2.44, DOOR[0] + .2, DOOR[1] - .2
P(dx, 1.11, zc, .045, 1.1, d - .015, 'red', bev=.006); P(dx, (1.66 + H0) / 2, zc, .045, H0 - 1.66, d - .015, 'band'); P(dx, (H1 + 2.66) / 2, zc, .045, 2.66 - H1, d - .015, 'band')
for z in (DOOR[0] + .104, DOOR[1] - .104): P(dx, (H0 + H1) / 2, z, .045, H1 - H0, .193, 'band'); P(dx - .026, (H0 + H1) / 2, z, .01, H1 - H0, .19, 'olive')
P(dx - .026, 1.14, zc, .01, 1.16, d - .03, 'olive'); P(dx - .026, 2.55, zc, .01, .22, d - .03, 'olive')
for o, m in ((.024, 'alu'), (-.032, 'back')): q.append(tube([(dx + o, y, z) for y, z in rr(H0, H1, e0, e1, .07)], .017, m, 8, False, True))
for k in (.34, .66): P(dx, (H0 + H1) / 2, e0 + (e1 - e0) * k, .022, H1 - H0, .024, 'alu')
P(dx + .001, 1.0875, zc, .048, .075, d - .013, 'gold'); P(dx + .035, 1.5, DOOR[0] + .09, .03, .03, .12, 'chrome', bev=.008)
for y in (.8, 1.55, 2.3): P(dx + .026, y, DOOR[1] - .02, .02, .1, .03, 'chrome', bev=.004)
for z in (DOOR[0] + .03, DOOR[1] - .03): P(dx + .024, 1.6, z, .006, 2.06, .02, 'black')
for y in (.95, 1.45): P(dx - .034, y, zc, .012, .03, d - .1, 'olive', bev=.004)
q += [tube([(dx - .03, 1.5, DOOR[0] + .1), (dx - .065, 1.5, DOOR[0] + .1)], .02, 'chrome', 12, False), tube([(dx - .06, 1.5, DOOR[0] + .1), (dx - .06, 1.505, DOOR[0] + .22)], .012, 'chrome', 10, False)]  # inside lever
q.append(make('pane', [(dx, H0, e0), (dx, H0, e1), (dx, H1, e1), (dx, H1, e0)], [(0, 1, 2, 3)], 'glass', False))
parts['door'] = join(q, 'door', (W, 1.1, DOOR[1]))

TREAD = ((-.1, .3), (-.13, .34), (-.14, .42), (-.125, .47), (-.1, .495), (-.05, .5), (-.045, .488), (-.03, .488), (-.025, .5), (.025, .5), (.03, .488), (.045, .488), (.05, .5), (.1, .495), (.125, .47), (.14, .42), (.13, .34), (.1, .3)) if FULL else ((-.1, .3), (-.14, .42), (-.1, .498), (.1, .498), (.14, .42), (.1, .3))
def wheel(name, x, z, rear):
    o = 1 if x > 0 else -1; q = []
    for off in ((0, -.31) if rear else (0,)):
        q.append(lathe([(a * o + off * o, r) for a, r in TREAD], 'rubber', 40 if FULL else 28, keep=False))
    disc = ((.1, .305), (.115, .3), (.1, .28), (-.02, .265), (-.05, .2), (-.05, .14), (.03, .13), (.05, .1), (.06, .001)) if rear else ((.1, .305), (.115, .3), (.1, .28), (.03, .26), (.075, .2), (.085, .14), (.15, .11), (.17, .08), (.175, .001))
    q.append(lathe([(a * o, r) for a, r in disc], 'rim', 32 if FULL else 18, keep=False))
    if FULL:
        for off in ((0, -.31) if rear else (0,)):
            for k in range(36):
                a = k * math.tau / 36
                for e in (-.085, 0, .085): a2 = a + (.06 if e == 0 else 0); q.append(box(off * o + e, .495 * math.cos(a2), .495 * math.sin(a2), .06, .024, .05, 'rubber', rx=a2, keep=False))
        for k in range(8): a = k * math.tau / 8 + .2; rh = .235; xh = (-.03 if rear else .066) * o; q.append(lathe([(0, .034), (.012 * o, .03), (.013 * o, .001)], 'black', 12, (xh, rh * math.cos(a), rh * math.sin(a)), keep=False))
        q.append(lathe([((.1 if rear else .1) * o, .285), (.13 * o, .293), (.13 * o, .305), (.1 * o, .312)], 'chrome', 32, keep=False))
    for k in range(10): a = k * math.tau / 10; u = -.045 if rear else .08; q.append(lathe([(u * o, .016), ((u + .03) * o, .016), ((u + .03) * o, .001)], 'steel', 6 if FULL else 4, (0, .17 * math.cos(a), .17 * math.sin(a)), keep=False))
    w = join(q, name); w.location = V(x, TYRE, z); parts[name] = w
for z, nm in ((AXLE, 'F'), (0, 'R')):
    for s, sd in ((1, 'L'), (-1, 'R')): wheel('wheel' + nm + sd, s * 1.08, z, nm == 'R')

ringp = [(.31 * math.cos(a), .31 * math.sin(a), 0) for a in [math.tau * i / 64 for i in range(64)]]
def facet(prof, mat):  # 12 flat sides that stay crisp after smoothing
    o = lathe(prof, mat, 12, axis='z', keep=False)
    for e in o.data.edges: e.use_edge_sharp = True
    return o
q = [tube(ringp, .0145, 'wheel', 14, False, True),
     facet([(-.07, .069), (-.066, .071), (-.03, .068), (.0, .058), (.03, .05), (.13, .04), (.13, .001)], 'wheel'),
     facet([(-.068, .07), (-.08, .068), (-.089, .058), (-.089, .047)], 'lamp'),  # polished cap: bevelled edge, ring, centre disc
     lathe([(-.089, .047), (-.084, .045), (-.084, .036), (-.09, .034)], 'wheel', 36, axis='z', keep=False),
     lathe([(-.09, .034), (-.092, .031), (-.092, .028), (-.0895, .027), (-.0905, .012), (-.0905, .001)], 'lamp', 36, axis='z', keep=False)]
for a in (-.28, math.pi + .28):  # round tapering spokes, sloping from the raised hub down to the rim
    u, v = Vector((math.cos(a), math.sin(a))), Vector((-math.sin(a), math.cos(a))); vs, n = [], 12
    for d0, hw, t, z in ((.045, .031, .025, -.036), (.1, .026, .019, -.03), (.2, .018, .0125, -.014), (.306, .0105, .009, 0)):
        for e in range(n): k = u * d0 + v * hw * math.cos(e * math.tau / n); vs.append((k.x, k.y, z + t * math.sin(e * math.tau / n)))
    q.append(make('spoke', vs, [(i * n + e, i * n + (e + 1) % n, (i + 1) * n + (e + 1) % n, (i + 1) * n + e) for i in range(3) for e in range(n)] + [tuple(range(n)), tuple(range(3 * n, 4 * n))], 'wheel', False))
parts['steering'] = join(q, 'steering'); parts['steering'].location = V(-.72, 1.76, 6.6)
def boot(n=40, m=14):  # soft leather cone, square at the floor, round and creased towards the lever
    vs = []
    for i in range(m + 1):
        t = i / m; r = .021 + .062 * (1 - t) ** 1.15
        for k in range(n):
            a = k * math.tau / n; sq = 1 / max(abs(math.cos(a)), abs(math.sin(a))); f = math.sin(math.pi * min(1, t * 1.15)) if t < .87 else 0
            q = r * (1 + (min(sq, 1.3) - 1) * (1 - t) ** 2) + f * (.008 * math.sin(5 * a + 6 * t) + .005 * math.sin(3 * a - 11 * t) + .003 * math.sin(9 * a + 15 * t)); vs.append((q * math.cos(a), -.012 + .19 * t, q * math.sin(a)))
    return make('boot', vs, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(m) for k in range(n)], 'boot', False)
def pear(c):  # smooth teal knob, widest near the top
    vs, n, pr = [], 24, [(-.046, .0135), (-.036, .0155), (-.02, .0225), (-.002, .031), (.014, .037), (.025, .0375), (.033, .032), (.038, .021), (.0405, .01), (.041, .001)]
    for h, r in pr: vs += [(r * math.cos(k * math.tau / n), c + h, r * math.sin(k * math.tau / n)) for k in range(n)]
    return make('pear', vs, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(pr) - 1) for k in range(n)], 'teal', False)
q = [boot(), tube([(0, .14, 0), (0, .365, 0)], .0115, 'wheel', 12, False), pear(.395)]
parts['lever'] = join(q, 'lever'); parts['lever'].location = V(-.395, 1.222, 6.27)
for nm, x in (('wiperL', .58), ('wiperR', -.45)):  # wipers hang from above the glass
    y = 2.76; z = fz(x, y) + .035
    K = dict(keep=False)
    q = [lathe([(-.06, .001), (-.06, .034), (-.01, .034), (.004, .026), (.03, .022), (.036, .012), (.036, .001)], 'black', 16, axis='z', **K), box(0, -.045, .022, .036, .1, .024, 'black', .006, **K)]  # motor boss, arm head
    vs = [(a * w, y, z + b * t) for y, z, w, t in ((-.07, .024, .014, .008), (-.3, .05, .011, .007), (-.5, .066, .008, .005)) for a, b in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    q.append(make('arm', vs, [(i * 4 + k, i * 4 + (k + 1) % 4, i * 4 + 4 + (k + 1) % 4, i * 4 + 4 + k) for i in range(2) for k in range(4)] + [(0, 1, 2, 3), (8, 9, 10, 11)], 'black', False))
    q.append(tube([(0, -.1, .012), (0, -.24, .03)], .007, 'chrome', 8, False))  # spring
    bz = lambda y: .018 + (-y) * .045
    q += [box(0, -.5, .062, .03, .06, .03, 'black', .005, **K), box(0, -.53, bz(-.53) + .018, .016, .4, .014, 'black', .004, rx=-.045, **K)]
    for h in (-.28, -.4, -.66, -.78): q.append(box(0, h, bz(h) + .008, .024, .05, .018, 'black', .003, rx=-.045, **K))
    q += [box(0, -.53, bz(-.53), .014, .7, .008, 'chrome', .002, rx=-.045, **K), box(0, -.53, bz(-.53) - .01, .009, .7, .016, 'rubber', rx=-.045, **K)]
    for o in q[4:]: o.data.transform(Matrix.Translation(V(0, -.5, 0)) @ Matrix.Rotation(.3, 4, 'Y') @ Matrix.Translation(-V(0, -.5, 0)))
    parts[nm] = join(q, nm); parts[nm].location = V(x, y, z)

bm = bmesh.new(); shell = join(static, 'shell'); join(glass, 'glass'); bm.free()
m = shell.modifiers.new('wn', 'WEIGHTED_NORMAL'); m.keep_sharp = True
# Ambient occlusion for the whole shell, baked once into its own texture
bpy.context.view_layer.objects.active = shell; bpy.ops.object.select_all(action='DESELECT'); shell.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0008, area_weight=.2); bpy.ops.object.mode_set(mode='OBJECT')
if '--no-ao' not in sys.argv:
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.render.bake.margin = 3; sc.world = bpy.data.worlds.new('ao'); sc.world.light_settings.distance = .9
    im = bpy.data.images.new('ao', 2048, 2048); hidden = [o for o in sc.objects if o.name in ('glass', 'wiperL', 'wiperR', 'steering', 'lever')]
    for o in hidden: o.hide_render = True
    for m in shell.data.materials: nd = m.node_tree.nodes.new('ShaderNodeTexImage'); nd.image = im; m.node_tree.nodes.active = nd
    bpy.ops.object.bake(type='AO')
    sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.color_mode = 'BW'; sc.render.image_settings.quality = 82; sc.view_settings.view_transform = 'Standard'; im.save_render(OUT.replace('.glb', '-ao.jpg'), scene=sc)
    for m in shell.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes.active)
# Split at the cab wall: looking forward from the driver's seat, the saloon is then skipped
bpy.ops.object.modifier_apply(modifier='wn')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
shell.data.polygons.foreach_set('select', [-p.center.y < 5.5 for p in shell.data.polygons])
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE', action='ENABLE'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
next(o for o in bpy.context.selected_objects if o != shell).name = 'shellRear'
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_texcoords=True)
PACK = OUT.replace('.glb', '.dat')  # not .bin: download managers grab those. Hosts do not reliably compress .glb, so pack it here; the browser unpacks it
with open(OUT, 'rb') as f, open(PACK, 'wb') as g: g.write(gzip.compress(f.read(), 9, mtime=0))
os.remove(OUT)
dg = bpy.context.evaluated_depsgraph_get(); tris = 0
for o in bpy.context.scene.objects:
    if o.type == 'MESH': o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
print('BUS', {'tris': tris, 'kb': os.path.getsize(PACK) // 1024, 'objects': [o.name for o in bpy.context.scene.objects], 'size': [round(v, 2) for v in shell.dimensions]})

if '--preview' in sys.argv:
    out = sys.argv[sys.argv.index('--preview') + 1]; sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x, sc.render.resolution_y = 1000, 620
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .7, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .9
    l = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); l.data.energy = 3; l.rotation_euler = (.7, .3, .9); sc.collection.objects.link(l)
    c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(c); sc.camera = c; c.data.clip_start = .05
    for nm, eye, at, lens in (('front', (5.5, 2.1, 14.5), (.2, 1.5, 5.2), 40), ('left', (13, 2.6, 2.3), (0, 1.5, 2.3), 38), ('rear', (-6, 3.2, -9.5), (0, 1.5, -.5), 38), ('cab', (-.74, 2.36, 6.38), (-.6, 1.95, 8.4), 20), ('inside', (0, 2.4, 5.2), (0, 1.9, 0), 20)):
        c.location = V(*eye); c.data.lens = lens; c.rotation_euler = (V(*at) - V(*eye)).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(out, nm + '.png'); bpy.ops.render.render(write_still=True)
