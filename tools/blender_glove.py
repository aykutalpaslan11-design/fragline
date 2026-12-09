# First-person glove (right hand, closed around a grip). Built from metaballs for a smooth, organic shape.
#   blender -b -P tools/blender_glove.py -- <output_dir>   or   python tools/blender_glove.py <output_dir>
# Frame: wrist at the origin, the hand points +Y, the grip it holds runs along X through (0, 0.065, -0.03),
# the back of the hand faces +Z. The game mirrors it for the left hand.
import bpy, bmesh, math, sys, os
from mathutils import Vector

OUT = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else os.path.join(os.path.dirname(__file__), '..', 'site', 'assets')
bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgb, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    return m


mb = bpy.data.metaballs.new('glove')
mb.resolution = 0.0035
mb.render_resolution = 0.0035
mb.threshold = 0.6
obj = bpy.data.objects.new('glove', mb)
bpy.context.collection.objects.link(obj)


def ball(co, r, stiff=2.0):
    e = mb.elements.new()
    e.type = 'BALL'
    e.co = co
    e.radius = r
    e.stiffness = stiff


def chain(points, r0, r1, step=0.006):
    pts = [Vector(p) for p in points]
    total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
    d = 0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        L = (b - a).length
        n = max(1, int(L / step))
        for k in range(n + 1):
            t = k / n
            p = a.lerp(b, t)
            f = (d + L * t) / total
            ball(p, r0 + (r1 - r0) * f)
        d += L


# palm + back of hand
for x in (-0.022, 0.0, 0.022):
    for y in (0.02, 0.045, 0.07):
        ball((x, y, 0.0), 0.03, 2.2)
# wrist / cuff
chain([(0, -0.03, 0.0), (0, 0.01, 0.0)], 0.036, 0.034, 0.008)
# fingers curled around the grip (index at +X)
for i, x in enumerate((0.03, 0.01, -0.01, -0.029)):
    k = 1.0 - abs(i - 1.2) * 0.06
    chain([(x, 0.088, 0.006), (x * 1.02, 0.11 * k + 0.005, -0.022), (x * 1.02, 0.1 * k, -0.058), (x * 0.95, 0.07, -0.068)], 0.0125, 0.0105)
# thumb wraps the other way
chain([(-0.036, 0.03, -0.012), (-0.045, 0.055, -0.045), (-0.03, 0.075, -0.07), (-0.01, 0.08, -0.075)], 0.0135, 0.011)

bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.convert(target='MESH')
g = bpy.context.active_object
dec = g.modifiers.new('dec', 'DECIMATE')
dec.ratio = 0.35
bpy.ops.object.modifier_apply(modifier='dec')
for p in g.data.polygons:
    p.use_smooth = True
g.data.materials.append(mat('glove', (0.022, 0.024, 0.027), 0.7))

bpy.ops.object.select_all(action='SELECT')
os.makedirs(OUT, exist_ok=True)
path = os.path.join(OUT, 'glove.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_texcoords=False, export_normals=True, export_yup=True)
print('EXPORTED', path, os.path.getsize(path), 'tris', sum(len(p.vertices) - 2 for p in g.data.polygons))
