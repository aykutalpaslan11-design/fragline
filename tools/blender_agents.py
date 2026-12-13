# Builds the FRAGLINE player models in Blender and exports them as rigged GLB files.
#   Blender 4.2+ / 5.x:  blender -b -P tools/blender_agents.py -- <output_dir>
#   or with the bpy module: python tools/blender_agents.py <output_dir>
# Each team gets one skinned mesh (body + gear) on a shared skeleton. The game animates the
# bones itself (walk cycle, crouch, aim, two-bone IK so the hands always hold the weapon).
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else os.path.join(os.path.dirname(__file__), '..', 'site', 'assets')
os.makedirs(OUT, exist_ok=True)


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


TEAMS = {
    'ct': dict(top='#3b4a5e', bottom='#2c3644', gear='#4d5866', dark='#1d2127', accent='#6aa7e8', lens='#0d141c', metal='#5a6068',
               skin='#c4936f', eye='#15110e', hair='#3a2a1e', web='#3a4452'),
    't': dict(top='#8c7552', bottom='#5a4831', gear='#625f3e', dark='#2a2219', accent='#a8432c', lens='#d98a22', metal='#4f4a40',
              skin='#a8724c', eye='#120d0a', hair='#1f1712', web='#4d4a30'),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mats(team):
    p = TEAMS[team]
    spec = {'top': (p['top'], .85, 0), 'bottom': (p['bottom'], .85, 0), 'gear': (p['gear'], .75, 0), 'dark': (p['dark'], .6, .05),
            'accent': (p['accent'], .8, 0), 'lens': (p['lens'], .08, .6), 'metal': (p['metal'], .4, .7),
            'skin': (p['skin'], .55, 0), 'eye': (p['eye'], .15, 0), 'hair': (p['hair'], .9, 0), 'web': (p['web'], .85, 0)}
    mats = {}
    for k, (hexc, rough, metal) in spec.items():
        m = bpy.data.materials.new(k)
        m.use_nodes = True
        b = m.node_tree.nodes.get('Principled BSDF')
        b.inputs['Base Color'].default_value = (*srgb(hexc), 1)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = metal
        mats[k] = m
    return mats


def link(obj):
    bpy.context.collection.objects.link(obj)
    return obj


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_mods(obj):
    activate(obj)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def finish(obj, mat, bone, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    vg = obj.vertex_groups.new(name=bone)
    vg.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')
    obj['bone'] = bone
    return obj


def rbox(name, size, loc, mat, bone, bevel=0.012, segs=2, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.to_mesh(me)
    bm.free()
    obj = link(bpy.data.objects.new(name, me))
    obj.scale = size
    obj.rotation_euler = rot
    obj.location = loc
    activate(obj)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel:
        m = obj.modifiers.new('bv', 'BEVEL')
        m.width = bevel
        m.segments = segs
        m.limit_method = 'NONE'
        apply_mods(obj)
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return finish(obj, mat, bone)


def cyl(name, r, depth, loc, mat, bone, rot=(0, 0, 0), scale=(1, 1, 1), verts=20, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel:
        m = obj.modifiers.new('bv', 'BEVEL')
        m.width = bevel
        m.segments = 2
        m.limit_method = 'ANGLE'
        apply_mods(obj)
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return finish(obj, mat, bone)


def sphere(name, r, loc, mat, bone, scale=(1, 1, 1), cut_below=None, segs=24, rings=14):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=r, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    if cut_below is not None:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < cut_below], context='VERTS')
        bm.to_mesh(obj.data)
        bm.free()
        m = obj.modifiers.new('sol', 'SOLIDIFY')
        m.thickness = 0.012
        apply_mods(obj)
    obj.scale = scale
    obj.location = loc
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return finish(obj, mat, bone)


def torus(name, R, r, loc, mat, bone, scale=(1, 1, 1), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=28, minor_segments=10, location=(0, 0, 0), rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.location = loc
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return finish(obj, mat, bone)


# ---------------------------------------------------------------- skeleton (character faces +Y, +X is its right)
J = {
    'pelvis': ((0, 0, 0.95), (0, 0, 1.07)),
    'spine': ((0, 0, 1.07), (0, 0, 1.24)),
    'chest': ((0, 0, 1.24), (0, 0, 1.45)),
    'neck': ((0, 0, 1.45), (0, 0.005, 1.55)),
    'head': ((0, 0.005, 1.55), (0, 0.01, 1.78)),
}
for s, x in (('R', 1), ('L', -1)):
    J[f'clavicle.{s}'] = ((0.03 * x, 0, 1.42), (0.19 * x, 0, 1.43))
    J[f'upperarm.{s}'] = ((0.19 * x, 0, 1.43), (0.36 * x, 0.01, 1.2))
    J[f'forearm.{s}'] = ((0.36 * x, 0.01, 1.2), (0.49 * x, 0.05, 1.0))
    J[f'hand.{s}'] = ((0.49 * x, 0.05, 1.0), (0.53 * x, 0.075, 0.91))
    J[f'thigh.{s}'] = ((0.095 * x, 0, 0.93), (0.11 * x, 0.012, 0.52))
    J[f'shin.{s}'] = ((0.11 * x, 0.012, 0.52), (0.11 * x, -0.005, 0.1))
    J[f'foot.{s}'] = ((0.11 * x, -0.005, 0.1), (0.11 * x, 0.15, 0.03))
PARENT = {'spine': 'pelvis', 'chest': 'spine', 'neck': 'chest', 'head': 'neck'}
for s in 'RL':
    PARENT.update({f'clavicle.{s}': 'chest', f'upperarm.{s}': f'clavicle.{s}', f'forearm.{s}': f'upperarm.{s}', f'hand.{s}': f'forearm.{s}',
                   f'thigh.{s}': 'pelvis', f'shin.{s}': f'thigh.{s}', f'foot.{s}': f'shin.{s}'})


def build_armature():
    arm = bpy.data.armatures.new('rig')
    obj = link(bpy.data.objects.new('rig', arm))
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    root = arm.edit_bones.new('root')
    root.head = (0, 0, 0)
    root.tail = (0, 0.15, 0)
    eb = {'root': root}
    for name in ['pelvis', 'spine', 'chest', 'neck', 'head'] + [f'{b}.{s}' for s in 'RL' for b in ('clavicle', 'upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot')]:
        b = arm.edit_bones.new(name)
        b.head, b.tail = J[name]
        eb[name] = b
    for name, par in PARENT.items():
        eb[name].parent = eb[par]
        if name.split('.')[0] in ('spine', 'chest', 'neck', 'head', 'forearm', 'hand', 'shin', 'foot', 'upperarm'):
            eb[name].use_connect = False
    eb['pelvis'].parent = root
    bpy.ops.object.mode_set(mode='OBJECT')
    return obj


# ---------------------------------------------------------------- smooth body (skin modifier)
def build_body(mats):
    V, E, R = [], [], []

    def add(co, r, parent=None):
        V.append(co)
        R.append(r)
        i = len(V) - 1
        if parent is not None:
            E.append((parent, i))
        return i
    pel = add((0, 0, 0.965), (0.165, 0.118))
    w = add((0, 0.0, 1.07), (0.158, 0.108), pel)
    b = add((0, 0.005, 1.17), (0.168, 0.115), w)
    c = add((0, 0.01, 1.29), (0.192, 0.124), b)
    uc = add((0, 0.0, 1.4), (0.19, 0.118), c)
    n0 = add((0, 0.0, 1.49), (0.062, 0.062), uc)
    add((0, 0.006, 1.57), (0.05, 0.05), n0)
    for x in (1, -1):
        sh = add((0.205 * x, 0, 1.42), (0.078, 0.078), uc)
        bi = add((0.28 * x, 0.004, 1.31), (0.068, 0.068), sh)
        el = add((0.36 * x, 0.01, 1.2), (0.057, 0.057), bi)
        fa = add((0.43 * x, 0.03, 1.1), (0.054, 0.05), el)
        add((0.49 * x, 0.05, 1.0), (0.043, 0.04), fa)
        hp = add((0.095 * x, 0, 0.92), (0.1, 0.104), pel)
        th = add((0.106 * x, 0.006, 0.72), (0.092, 0.097), hp)
        kn = add((0.11 * x, 0.014, 0.52), (0.071, 0.075), th)
        ca = add((0.11 * x, -0.006, 0.34), (0.07, 0.075), kn)
        add((0.11 * x, 0.0, 0.11), (0.052, 0.056), ca)
    me = bpy.data.meshes.new('body')
    me.from_pydata(V, E, [])
    obj = link(bpy.data.objects.new('body', me))
    sk = obj.modifiers.new('skin', 'SKIN')
    sk.use_smooth_shade = True
    for i, r in enumerate(R):
        me.skin_vertices[0].data[i].radius = r
    me.skin_vertices[0].data[pel].use_root = True
    sub = obj.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    apply_mods(obj)
    # top / bottom cloth by height
    obj.data.materials.append(mats['top'])
    obj.data.materials.append(mats['bottom'])
    for poly in obj.data.polygons:
        z = poly.center.z
        poly.material_index = 1 if z < 0.985 and abs(poly.center.x) < 0.3 else 0
        poly.use_smooth = True
    return obj


def build_gear(team, mats):
    M = mats
    g = []
    ct = team == 'ct'
    # head: a real face (skin, nose, brow, ears, eyes) under team headgear
    g.append(sphere('head', 0.106, (0, 0.006, 1.648), M['skin'], 'head', scale=(0.88, 0.98, 1.1)))
    g.append(sphere('jaw', 0.078, (0, 0.024, 1.59), M['skin'], 'head', scale=(0.9, 1.0, 0.8)))
    g.append(sphere('nose', 0.015, (0, 0.104, 1.638), M['skin'], 'head', scale=(0.75, 1.0, 1.55)))
    g.append(sphere('brow', 0.055, (0, 0.07, 1.676), M['skin'], 'head', scale=(1.3, 0.5, 0.32)))
    for x in (1, -1):
        g.append(sphere(f'ear{x}', 0.022, (0.094 * x, -0.004, 1.645), M['skin'], 'head', scale=(0.35, 0.75, 1.15)))
        g.append(sphere(f'eye{x}', 0.011, (0.033 * x, 0.093, 1.66), M['eye'], 'head', segs=12, rings=8))
    if ct:
        # balaclava over the lower face, ballistic helmet, headset, NVG mount, goggles pushed up on the helmet
        g.append(sphere('bala', 0.1, (0, 0.02, 1.592), M['dark'], 'head', scale=(1.04, 1.1, 0.78)))
        g.append(sphere('bala_back', 0.112, (0, -0.006, 1.64), M['dark'], 'head', scale=(0.95, 0.95, 1.08), cut_below=-0.06))
        g.append(sphere('helmet', 0.136, (0, -0.004, 1.672), M['gear'], 'head', scale=(0.98, 1.06, 0.98), cut_below=-0.01))
        g.append(torus('helmet_rim', 0.132, 0.012, (0, -0.004, 1.669), M['gear'], 'head', scale=(0.99, 1.07, 1)))
        for x in (1, -1):
            g.append(rbox(f'rail{x}', (0.012, 0.09, 0.022), (0.137 * x, -0.005, 1.693), M['dark'], 'head', bevel=0.004))
            g.append(cyl(f'cup{x}', 0.042, 0.035, (0.118 * x, 0.0, 1.64), M['dark'], 'head', rot=(0, math.pi / 2, 0), bevel=0.008))
        g.append(torus('headband', 0.12, 0.008, (0, -0.005, 1.66), M['dark'], 'head', scale=(1.0, 0.5, 1.0), rot=(0, math.pi / 2, 0)))
        g.append(rbox('mic', (0.01, 0.07, 0.01), (0.09, 0.09, 1.6), M['dark'], 'head', bevel=0.004, rot=(0, 0, 0.5)))
        g.append(rbox('nvg_mount', (0.05, 0.03, 0.045), (0, 0.124, 1.745), M['dark'], 'head', bevel=0.008))
        g.append(rbox('goggles', (0.17, 0.04, 0.05), (0, 0.112, 1.718), M['lens'], 'head', bevel=0.014, rot=(-0.35, 0, 0)))
        g.append(torus('strap', 0.118, 0.009, (0, 0.0, 1.71), M['dark'], 'head', scale=(0.98, 1.0, 1)))
        g.append(rbox('velcro', (0.07, 0.01, 0.035), (0, -0.14, 1.7), M['accent'], 'head', bevel=0.004, rot=(0.3, 0, 0)))
    else:
        # beanie, stubble beard, scarf; goggles on the forehead
        g.append(sphere('beanie', 0.118, (0, -0.004, 1.68), M['accent'], 'head', scale=(0.96, 1.04, 1.0), cut_below=-0.02))
        g.append(torus('beanie_fold', 0.108, 0.022, (0, -0.002, 1.695), M['accent'], 'head', scale=(0.97, 1.04, 1)))
        g.append(sphere('beard', 0.08, (0, 0.03, 1.588), M['hair'], 'head', scale=(0.94, 1.0, 0.72), cut_below=-0.01))
        g.append(rbox('moustache', (0.05, 0.012, 0.01), (0, 0.098, 1.612), M['hair'], 'head', bevel=0.004))
        g.append(rbox('mouth', (0.028, 0.008, 0.005), (0, 0.095, 1.6), M['eye'], 'head', bevel=0.002))
        g.append(rbox('goggles', (0.165, 0.035, 0.045), (0, 0.104, 1.715), M['lens'], 'head', bevel=0.014, rot=(-0.25, 0, 0)))
        g.append(torus('strap', 0.112, 0.008, (0, 0.0, 1.71), M['dark'], 'head', scale=(0.96, 1.0, 1)))
        g.append(torus('scarf', 0.078, 0.038, (0, 0.012, 1.495), M['accent'], 'neck', scale=(1.1, 1.0, 0.8)))
        g.append(torus('scarf2', 0.07, 0.03, (0, 0.02, 1.53), M['accent'], 'neck', scale=(1.12, 1.05, 0.7)))
        g.append(rbox('scarf_tail', (0.09, 0.03, 0.14), (0.03, 0.09, 1.41), M['accent'], 'chest', bevel=0.012, rot=(0.25, 0, 0.15)))
    # torso gear
    if ct:
        g.append(rbox('plate_front', (0.33, 0.06, 0.3), (0, 0.13, 1.27), M['gear'], 'chest', bevel=0.022, segs=3))
        g.append(rbox('plate_back', (0.33, 0.055, 0.32), (0, -0.127, 1.28), M['gear'], 'chest', bevel=0.022, segs=3))
        g.append(cyl('cummerbund', 1.0, 0.13, (0, 0.0, 1.16), M['gear'], 'spine', scale=(0.2, 0.14, 1), verts=24))
        for x in (1, -1):
            g.append(rbox(f'strap{x}', (0.065, 0.23, 0.035), (0.11 * x, 0.0, 1.432), M['gear'], 'chest', bevel=0.012))
            g.append(rbox(f'elbow{x}', (0.066, 0.06, 0.075), (0.362 * x, 0.045, 1.2), M['dark'], f'forearm.{"R" if x > 0 else "L"}', bevel=0.02))
        for i, x in enumerate((-0.085, 0, 0.085)):
            g.append(rbox(f'mag{i}', (0.072, 0.048, 0.11), (x, 0.174, 1.215), M['gear'], 'chest', bevel=0.012))
            g.append(rbox(f'magflap{i}', (0.075, 0.052, 0.02), (x, 0.175, 1.272), M['dark'], 'chest', bevel=0.006))
        g.append(rbox('admin', (0.16, 0.03, 0.08), (0, 0.167, 1.355), M['dark'], 'chest', bevel=0.01))
        for row in range(3):  # MOLLE webbing on the back plate
            g.append(rbox(f'molle{row}', (0.3, 0.012, 0.018), (0, -0.157, 1.19 + row * 0.05), M['web'], 'chest', bevel=0.004))
        for x in (1, -1):
            g.append(rbox(f'sidepouch{x}', (0.05, 0.09, 0.11), (0.19 * x, 0.02, 1.2), M['gear'], 'chest', bevel=0.015))
            g.append(sphere(f'shoulderpad{x}', 0.07, (0.25 * x, 0.0, 1.405), M['gear'], f'upperarm.{"R" if x > 0 else "L"}', scale=(0.85, 1.0, 0.6), cut_below=-0.01))
            s_ = 'R' if x > 0 else 'L'
            g.append(rbox(f'holster{x}', (0.05, 0.1, 0.17), (0.17 * x, 0.02, 0.76), M['dark'], f'thigh.{s_}', bevel=0.015) if x > 0 else rbox(f'dump{x}', (0.06, 0.12, 0.1), (0.17 * x, -0.02, 0.86), M['gear'], f'thigh.{s_}', bevel=0.02))
            g.append(cyl(f'legstrap{x}', 0.1, 0.02, (0.11 * x, 0.008, 0.7), M['web'], f'thigh.{s_}', verts=16))
        g.append(rbox('patch', (0.06, 0.01, 0.035), (0.1, 0.165, 1.355), M['accent'], 'chest', bevel=0.003))
        g.append(rbox('radio', (0.2, 0.08, 0.26), (0, -0.187, 1.29), M['dark'], 'chest', bevel=0.02))
        g.append(cyl('antenna', 0.006, 0.34, (0.07, -0.2, 1.57), M['dark'], 'chest', verts=8))
    else:
        g.append(rbox('rig', (0.35, 0.05, 0.17), (0, 0.13, 1.2), M['gear'], 'chest', bevel=0.018, segs=3))
        for i, x in enumerate((-0.1, 0.0, 0.1)):
            g.append(rbox(f'akmag{i}', (0.075, 0.05, 0.14), (x, 0.167, 1.23), M['gear'], 'chest', bevel=0.014))
        for x in (1, -1):
            g.append(rbox(f'harness{x}', (0.05, 0.03, 0.42), (0.085 * x, -0.124, 1.28), M['dark'], 'chest', bevel=0.01, rot=(0, 0.35 * x, 0)))
            g.append(rbox(f'hstrap{x}', (0.05, 0.25, 0.03), (0.105 * x, 0.0, 1.43), M['dark'], 'chest', bevel=0.01))
            g.append(rbox(f'pocket{x}', (0.035, 0.11, 0.13), (0.2 * x, 0.01, 0.73), M['bottom'], f'thigh.{"R" if x > 0 else "L"}', bevel=0.015))
        g.append(rbox('pack', (0.24, 0.1, 0.22), (0, -0.182, 1.2), M['gear'], 'chest', bevel=0.03, segs=3))
        g.append(torus('collar', 0.085, 0.022, (0, -0.01, 1.47), M['top'], 'chest', scale=(1.25, 1.1, 0.6)))
        g.append(rbox('zip', (0.012, 0.01, 0.2), (0, 0.128, 1.36), M['metal'], 'chest', bevel=0.003))
        for x in (1, -1):
            s_ = 'R' if x > 0 else 'L'
            g.append(torus(f'sleeve{x}', 0.054, 0.018, (0.43 * x, 0.03, 1.1), M['top'], f'forearm.{s_}', rot=(0, 0.75 * x, 0.3)))
            g.append(rbox(f'kneepatch{x}', (0.1, 0.03, 0.11), (0.11 * x, 0.075, 0.52), M['bottom'], f'shin.{s_}', bevel=0.02))
    # belt + pouches
    g.append(torus('belt', 0.168, 0.027, (0, 0.0, 0.99), M['dark'], 'pelvis', scale=(1.0, 0.72, 1.0)))
    g.append(rbox('buckle', (0.06, 0.02, 0.04), (0, 0.124, 0.99), M['metal'], 'pelvis', bevel=0.006))
    for x in (1, -1):
        s = 'R' if x > 0 else 'L'
        g.append(rbox(f'beltpouch{x}', (0.05, 0.08, 0.08), (0.175 * x, -0.03, 0.97), M['gear'], 'pelvis', bevel=0.012))
        # knee pads, boots, gloves
        if ct:
            g.append(rbox(f'knee{x}', (0.11, 0.05, 0.13), (0.11 * x, 0.08, 0.52), M['dark'], f'shin.{s}', bevel=0.022, segs=3))
        g.append(rbox(f'boot{x}', (0.125, 0.28, 0.13), (0.11 * x, 0.045, 0.062), M['dark'], f'foot.{s}', bevel=0.035, segs=3))
        g.append(rbox(f'sole{x}', (0.13, 0.29, 0.025), (0.11 * x, 0.045, 0.0125), M['metal'], f'foot.{s}', bevel=0.008))
        g.append(cyl(f'cuff{x}', 0.064, 0.12, (0.11 * x, -0.005, 0.15), M['dark'], f'foot.{s}', verts=16, bevel=0.01))
        g.append(rbox(f'palm{x}', (0.045, 0.085, 0.09), (0.505 * x, 0.066, 0.95), M['dark'], f'hand.{s}', bevel=0.02, rot=(0.25, 0, 0.3 * x)))
        g.append(rbox(f'fingers{x}', (0.05, 0.05, 0.075), (0.522 * x, 0.11, 0.91), M['dark'], f'hand.{s}', bevel=0.02, rot=(0.25, 0, 0.3 * x)))
        g.append(rbox(f'thumb{x}', (0.02, 0.05, 0.022), (0.49 * x, 0.105, 0.96), M['dark'], f'hand.{s}', bevel=0.009, rot=(0.6, 0, 0.3 * x)))
    return g


def bake_ao(obj):
    # ambient occlusion baked into vertex colours (Cycles, CPU): crevices under the vest, armpits, between the legs
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 64
    if not sc.world:
        sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 0.22
    me = obj.data
    attr = me.color_attributes.new(name='AO', type='FLOAT_COLOR', domain='POINT')
    me.color_attributes.active_color = attr
    me.attributes.active_color = attr
    activate(obj)
    sc.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.bake(type='AO')
    # soften: keep the darkest creases at ~45% so lit cloth stays readable
    for d in attr.data:
        a = d.color[0]
        v = 0.45 + 0.55 * (a ** 0.8)
        d.color = (v, v, v, 1.0)
    print('baked AO on', len(attr.data), 'verts')


def build(team):
    reset()
    mats = make_mats(team)
    rig = build_armature()
    body = build_body(mats)
    # automatic weights for the smooth body
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    gear = build_gear(team, mats)
    # join gear into the body (each piece is 100% on its bone)
    bpy.ops.object.select_all(action='DESELECT')
    for o in gear:
        o.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    body.name = f'agent_{team}'
    # tidy
    activate(body)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    bake_ao(body)
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    bpy.ops.object.select_all(action='SELECT')
    path = os.path.join(OUT, f'agent_{team}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
                              export_texcoords=False, export_normals=True, export_materials='EXPORT', export_yup=True,
                              export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True)
    print(f'EXPORTED {path} tris={tris} size={os.path.getsize(path)}')


for t in ('ct', 't'):
    build(t)
