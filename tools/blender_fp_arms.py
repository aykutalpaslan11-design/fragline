# Builds the first-person arms (sleeve + tactical glove with jointed fingers) and exports a rigged GLB.
#   Blender 4.2+ / 5.x:  blender -b -P tools/blender_fp_arms.py -- <output_dir>
#   or with the bpy module: python tools/blender_fp_arms.py <output_dir>
# One right arm; the game mirrors it for the left. Every finger joint is a bone, so the game can
# curl the fingers around each weapon's grip and animate them (karambit spins, knife tosses...).
# Rest pose: arm points +Y, palm faces -Z, thumb on the -X side. Materials: glove, pad, sleeve, cuff.
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else os.path.join(os.path.dirname(__file__), '..', 'site', 'assets')
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgb, rough, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


M = {
    'glove': mat('glove', (0.016, 0.018, 0.021), 0.72),
    'pad': mat('pad', (0.03, 0.033, 0.038), 0.45, 0.1),
    'sleeve': mat('sleeve', (0.06, 0.08, 0.11), 0.88),
    'cuff': mat('cuff', (0.035, 0.045, 0.06), 0.85),
}

# ---------------------------------------------------------------- skeleton
J = {}
J['upperarm'] = ((0, -0.30, 0), (0, 0, 0))
J['forearm'] = ((0, 0, 0), (0, 0.255, 0))
J['hand'] = ((0, 0.255, 0), (0, 0.335, 0))
FINGERS = {
    # name: (knuckle, direction, segment lengths, radii)
    'index': ((-0.0265, 0.334, 0.002), (-0.06, 1, 0), (0.041, 0.025, 0.021), (0.0098, 0.0091, 0.0084)),
    'middle': ((-0.0085, 0.338, 0.003), (-0.01, 1, 0), (0.045, 0.028, 0.022), (0.0101, 0.0093, 0.0085)),
    'ring': ((0.0095, 0.335, 0.002), (0.04, 1, 0), (0.042, 0.026, 0.021), (0.0096, 0.0089, 0.0082)),
    'pinky': ((0.026, 0.327, 0.0), (0.1, 1, 0), (0.033, 0.021, 0.019), (0.0086, 0.008, 0.0075)),
}
for f, (k, d, L, _) in FINGERS.items():
    d = Vector(d).normalized()
    p = Vector(k)
    for i, l in enumerate(L):
        q = p + d * l
        J[f'{f}{i + 1}'] = (tuple(p), tuple(q))
        p = q
# thumb: metacarpal from the base of the palm, then two phalanges, angled forward/out/down
tb = Vector((-0.017, 0.27, -0.006))
td = [Vector((-0.6, 0.75, -0.28)).normalized(), Vector((-0.38, 0.9, -0.2)).normalized(), Vector((-0.25, 0.96, -0.12)).normalized()]
tl = (0.04, 0.032, 0.027)
p = tb
for i in range(3):
    q = p + td[i] * tl[i]
    J[f'thumb{i + 1}'] = (tuple(p), tuple(q))
    p = q
PARENT = {'forearm': 'upperarm', 'hand': 'forearm'}
for f in list(FINGERS) + ['thumb']:
    PARENT[f'{f}1'] = 'hand'
    PARENT[f'{f}2'] = f'{f}1'
    PARENT[f'{f}3'] = f'{f}2'

arm = bpy.data.armatures.new('fp_rig')
rig = bpy.data.objects.new('fp_rig', arm)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for name, (h, t) in J.items():
    b = arm.edit_bones.new(name)
    b.head, b.tail = h, t
    b.roll = 0
    eb[name] = b
for c, par in PARENT.items():
    eb[c].parent = eb[par]
    eb[c].use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- mesh pieces (each rigid on one bone)
pieces = []


def new_obj(name, bm, material, bone, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(material)
    for p in o.data.polygons:
        p.use_smooth = smooth
    vg = o.vertex_groups.new(name=bone)
    vg.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
    pieces.append(o)
    return o


def capsule(name, p0, p1, r0, r1, material, bone, seg=14, rings=10):
    """Rounded segment from p0 to p1 (radius r0 -> r1)."""
    p0, p1 = Vector(p0), Vector(p1)
    ax = p1 - p0
    L = ax.length
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts:
        z = v.co.z
        if z > 0:
            v.co = Vector((v.co.x * r1, v.co.y * r1, z * r1 + L))
        else:
            v.co = Vector((v.co.x * r0, v.co.y * r0, z * r0))
    rot = Vector((0, 0, 1)).rotation_difference(ax.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(p0) @ rot, verts=bm.verts)
    return new_obj(name, bm, material, bone)


def rounded_box(name, center, size, material, bone, bevel=0.01, taper=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if taper:  # narrower toward -Y (wrist)
            k = 1 - taper * (0.5 - v.co.y / size[1])
            v.co.x *= k
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=3, affect='EDGES', profile=0.5)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return new_obj(name, bm, material, bone)


def tube(name, y0, y1, prof, material, bone, seg=20, squash=0.86):
    """Lathe along +Y: prof = [(t, r)] with t in 0..1 between y0 and y1."""
    bm = bmesh.new()
    rows = []
    for t, r in prof:
        y = y0 + (y1 - y0) * t
        row = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            row.append(bm.verts.new((math.cos(a) * r, y, math.sin(a) * r * squash)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    # caps
    bm.faces.new(list(reversed(rows[0])))
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, material, bone)


# sleeve: upper arm + forearm with a few cloth folds, rolled cuff near the wrist
tube('sleeve_up', -0.30, 0.02, [(0, 0.06), (0.5, 0.061), (1, 0.056)], M['sleeve'], 'upperarm')
capsule('elbow', (0, -0.012, 0), (0, 0.012, 0), 0.056, 0.055, M['sleeve'], 'forearm')
tube('sleeve_fore', -0.01, 0.222, [(0, 0.055), (0.12, 0.057), (0.25, 0.052), (0.38, 0.054), (0.52, 0.049), (0.66, 0.05), (0.8, 0.045), (0.92, 0.046), (1, 0.044)], M['sleeve'], 'forearm')
tube('cuff', 0.2, 0.236, [(0, 0.047), (0.2, 0.05), (0.8, 0.05), (1, 0.046)], M['cuff'], 'forearm')
# glove cuff + wrist strap (follow the forearm so a bent wrist never shows the cuff's end)
tube('glove_cuff', 0.2, 0.262, [(0, 0.041), (0.5, 0.039), (0.85, 0.035), (1, 0.03)], M['glove'], 'forearm', squash=0.8)
tube('strap', 0.226, 0.246, [(0, 0.042), (0.5, 0.043), (1, 0.042)], M['pad'], 'forearm', squash=0.82)
capsule('wrist', (0, 0.252, 0), (0, 0.268, 0), 0.029, 0.03, M['glove'], 'hand', seg=14, rings=10)
# palm + back of hand
rounded_box('palm', (0.0, 0.302, -0.001), (0.074, 0.082, 0.03), M['glove'], 'hand', bevel=0.012, taper=0.18)
rounded_box('backpad', (0.0, 0.308, 0.0145), (0.062, 0.052, 0.008), M['pad'], 'hand', bevel=0.004)
capsule('knuckles', (-0.03, 0.334, 0.011), (0.03, 0.329, 0.011), 0.0085, 0.008, M['pad'], 'hand', seg=12, rings=8)
capsule('palmheel', (-0.012, 0.272, -0.012), (0.022, 0.275, -0.012), 0.014, 0.013, M['glove'], 'hand', seg=12, rings=8)
# fingers
for f, (k, d, L, R) in FINGERS.items():
    for i in range(3):
        h, t = J[f'{f}{i + 1}']
        r0 = R[i]
        r1 = R[i] * (0.97 if i < 2 else 0.88)
        capsule(f'{f}{i + 1}', h, t, r0, r1, M['glove'], f'{f}{i + 1}')
        if i == 0:  # padded knuckle on the proximal segment
            c = Vector(h) + (Vector(t) - Vector(h)) * 0.45 + Vector((0, 0, r0 * 0.75))
            capsule(f'{f}pad', c - Vector((0, 0.009, 0)), c + Vector((0, 0.009, 0)), r0 * 0.55, r0 * 0.55, M['pad'], f'{f}1', seg=10, rings=6)
TR = (0.0135, 0.0112, 0.0098)
for i in range(3):
    h, t = J[f'thumb{i + 1}']
    capsule(f'thumb{i + 1}', h, t, TR[i], TR[i] * (0.95 if i < 2 else 0.86), M['glove'], f'thumb{i + 1}')

# ---------------------------------------------------------------- join + skin + export
bpy.ops.object.select_all(action='DESELECT')
for o in pieces:
    o.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = 'fp_arm'
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE')
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
bpy.ops.object.select_all(action='SELECT')
path = os.path.join(OUT, 'fp_arms.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
                          export_texcoords=False, export_normals=True, export_materials='EXPORT', export_yup=True)
print(f'EXPORTED {path} tris={tris} size={os.path.getsize(path)}')
