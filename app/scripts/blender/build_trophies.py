"""
Blender 4.0 headless script: Generate 20 bespoke 3D soft-clay story trophies.

For each of the 20 Star Word Island stories, builds a unique tactile polymer-clay
keepsake sculpture on a warm wooden & brass pedestal, then:
  1. Exports a lightweight binary glTF (.glb) to app/public/models/trophies/<slug>.glb
     for lazy-loaded interactive 360-degree Three.js viewing.
  2. Renders a crisp 320x320 Cycles studio WebP thumbnail on #faf4e6 warm cream
     to app/public/images/trophies/<slug>.webp for zero-WebGL instant shelf loading.
  3. Writes app/public/images/trophies/catalog.json with titles & metadata.

Run:
  blender --background --python app/scripts/blender/build_trophies.py
"""
import json
import math
import os
import subprocess
import bpy
from mathutils import Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
GLB_DIR = os.path.join(REPO_ROOT, "app", "public", "models", "trophies")
IMG_DIR = os.path.join(REPO_ROOT, "app", "public", "images", "trophies")
os.makedirs(GLB_DIR, exist_ok=True)
os.makedirs(IMG_DIR, exist_ok=True)

TROPHIES = [
    {"id": "flag-in-the-fog",         "name": "Fog Hill Flag",       "nameZh": "雾山红旗奖杯",     "season": 1},
    {"id": "spot-the-cub",            "name": "Golden Cub Charm",    "nameZh": "小豹金徽奖杯",     "season": 1},
    {"id": "a-lot-of-dots",           "name": "Dot Art Palette",     "nameZh": "点点调色盘奖杯",   "season": 1},
    {"id": "the-big-tug",             "name": "Sunny Tug Knot",      "nameZh": "拔河金结奖杯",     "season": 1},
    {"id": "one-hundred-steps",       "name": "Hilltop Cottage",     "nameZh": "山顶小屋奖杯",     "season": 1},
    {"id": "mia-can-cook",            "name": "Ruby Berry Jam",      "nameZh": "红莓果酱罐奖杯",   "season": 1},
    {"id": "camp-by-the-pond",        "name": "Pond Camp Lantern",   "nameZh": "池塘露营灯奖杯",   "season": 2},
    {"id": "shop-by-the-ship",        "name": "Harbor Sailboat",     "nameZh": "海港小帆船奖杯",   "season": 2},
    {"id": "band-on-the-bench",       "name": "Park Parade Drum",    "nameZh": "长椅小鼓奖杯",     "season": 2},
    {"id": "cake-by-the-lake",        "name": "Lakeside Cake",       "nameZh": "湖畔生日蛋糕奖杯", "season": 2},
    {"id": "tune-at-home",            "name": "Golden Melody Note",  "nameZh": "金色音符奖杯",     "season": 2},
    {"id": "prince-on-stage",         "name": "Stage Star Crown",    "nameZh": "舞台星冠奖杯",     "season": 2},
    {"id": "sunset-picnic",           "name": "Sunset Windmill",     "nameZh": "日落风车奖杯",     "season": 2},
    {"id": "sunny-bridge-fair",       "name": "Garden Fair Bridge",  "nameZh": "晴天小桥奖杯",     "season": 2},
    {"id": "stars-at-the-farm",       "name": "Starry Red Barn",     "nameZh": "星空红谷仓奖杯",   "season": 2},
    {"id": "rain-train-to-the-beach", "name": "Coastal Rain Train",  "nameZh": "海滩小火车奖杯",   "season": 2},
    {"id": "moonlight-pie-camp",      "name": "Moonlit Berry Pie",   "nameZh": "月光果派奖杯",     "season": 2},
    {"id": "crown-at-the-fair",       "name": "Harvest Feather Crown","nameZh": "丰收羽毛皇冠奖杯", "season": 2},
    {"id": "castle-on-the-cliff",      "name": "Cliff Stone Castle",    "nameZh": "悬崖石堡奖杯",     "season": 2},
    {"id": "star-island-parade",       "name": "Rainbow Parade Arch",   "nameZh": "星词岛彩虹拱门",   "season": 2},
    {"id": "secret-of-the-lighthouse", "name": "Beacon Lighthouse",     "nameZh": "海角灯塔奖杯",     "season": 3},
    {"id": "the-clockwork-owl",        "name": "Clockwork Brass Owl",   "nameZh": "发条猫头鹰奖杯",   "season": 3},
    {"id": "echo-in-the-crystal-cave", "name": "Crystal Echo Cluster",  "nameZh": "水晶回声簇奖杯",   "season": 3},
    {"id": "the-midnight-bakery-race", "name": "Midnight Croissant",    "nameZh": "午夜羊角包奖杯",   "season": 3},
    {"id": "snow-fox-express",         "name": "Snow Fox Express",      "nameZh": "雪狐特快列车奖杯", "season": 3},
    {"id": "garden-of-giant-pumpkins", "name": "Giant Prize Pumpkin",   "nameZh": "巨型金南瓜奖杯",   "season": 3},
    {"id": "coral-reef-postal-boat",   "name": "Coral Postal Boat",     "nameZh": "珊瑚邮递船奖杯",   "season": 3},
    {"id": "paper-plane-olympics",     "name": "Champion Paper Plane",  "nameZh": "冠军纸飞机奖杯",   "season": 3},
    {"id": "shadow-puppet-theater",    "name": "Shadow Puppet Stage",   "nameZh": "皮影戏舞台奖杯",   "season": 3},
]


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    def to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (to_lin(r), to_lin(g), to_lin(b), alpha)


def make_mat(name, hex_color, roughness=0.58, metallic=0.0, emission=0.0):
    """Clean glTF-friendly PBR clay material (exports cleanly to Three.js + looks matte in Cycles)."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba(hex_color)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission > 0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(hex_color)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


def finalize_mesh(obj, mat, subsurf=1):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    if subsurf > 0:
        mod = obj.modifiers.new("Sub", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def sphere(loc, scale, mat, seg=18, rings=12, sub=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=1.0, location=loc)
    o = bpy.context.active_object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    return finalize_mesh(o, mat, sub)


def box(loc, scale, mat, rot=(0, 0, 0), bevel=0.07):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        b = o.modifiers.new("Bev", "BEVEL")
        b.width = min(bevel, min(scale) * 0.28)
        b.segments = 2
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=b.name)
    return finalize_mesh(o, mat, 0)


def cyl(loc, r, h, mat, rot=(0, 0, 0), verts=22, bevel=0.03):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    if bevel > 0:
        b = o.modifiers.new("Bev", "BEVEL")
        b.width = min(bevel, r * 0.25, h * 0.25)
        b.segments = 2
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=b.name)
    return finalize_mesh(o, mat, 0)


def cone(loc, r1, r2, h, mat, rot=(0, 0, 0), verts=22):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    return finalize_mesh(o, mat, 0)


def torus(loc, major, minor, mat, rot=(0, 0, 0), maj_seg=28, min_seg=12):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=maj_seg, minor_segments=min_seg,
        major_radius=major, minor_radius=minor, location=loc, rotation=rot,
    )
    o = bpy.context.active_object
    return finalize_mesh(o, mat, 0)


def star_5(loc, outer_r, inner_r, depth, mat, rot=(math.pi / 2, 0, 0)):
    """Build a plump 5-point clay star medal."""
    mesh = bpy.data.meshes.new("StarMesh")
    obj = bpy.data.objects.new("Star", mesh)
    bpy.context.scene.collection.objects.link(obj)
    verts = [(0.0, 0.0, depth * 0.65), (0.0, 0.0, -depth * 0.65)]
    for i in range(10):
        ang = math.pi / 2 + i * (math.pi / 5)
        r = outer_r if i % 2 == 0 else inner_r
        verts.append((math.cos(ang) * r, math.sin(ang) * r, 0.0))
    faces = []
    for i in range(10):
        a = 2 + i
        b = 2 + ((i + 1) % 10)
        faces.append((0, a, b))
        faces.append((1, b, a))
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj.location = loc
    obj.rotation_euler = rot
    return finalize_mesh(obj, mat, 1)


def build_pedestal(season):
    """Cozy warm wooden & gold clay trophy base (top sits at z=0.38)."""
    m_wood = make_mat("PedWood", "#8f5c3a", roughness=0.55)
    m_rim = make_mat("PedGold", "#f4c349", roughness=0.32, metallic=0.45)
    m_top = make_mat("PedTop", "#e8d6b3" if season == 1 else "#d6ede8", roughness=0.65)
    parts = [
        cyl((0, 0, 0.14), 1.02, 0.28, m_wood, verts=28, bevel=0.05),
        cyl((0, 0, 0.30), 0.90, 0.08, m_rim, verts=28, bevel=0.02),
        cyl((0, 0, 0.36), 0.84, 0.06, m_top, verts=28, bevel=0.02),
        star_5((0, -0.98, 0.14), 0.16, 0.07, 0.08, m_rim, rot=(math.pi / 2, 0, 0)),
    ]
    return parts


def build_trophy_model(tid, season):
    parts = build_pedestal(season)
    z0 = 0.39  # top of pedestal

    m_coral = make_mat("ClayCoral", "#e56a52")
    m_red = make_mat("ClayRed", "#d94b45")
    m_yellow = make_mat("ClayYellow", "#f6cb56")
    m_gold = make_mat("ClayGold", "#f3be3e", roughness=0.30, metallic=0.45)
    m_teal = make_mat("ClayTeal", "#4db3ab")
    m_blue = make_mat("ClayBlue", "#5c9ce6")
    m_sky = make_mat("ClaySky", "#79c8f2")
    m_purple = make_mat("ClayPurple", "#946fd0")
    m_pink = make_mat("ClayPink", "#ef8da8")
    m_green = make_mat("ClayGreen", "#70bc6c")
    m_cream = make_mat("ClayCream", "#fdf2dc")
    m_white = make_mat("ClayWhite", "#ffffff")
    m_wood = make_mat("ClayWood", "#9c6642")
    m_stone = make_mat("ClayStone", "#dcd2c2")
    m_brown = make_mat("ClayBrown", "#5a3d2b")
    m_glow = make_mat("ClayGlow", "#ffe282", roughness=0.25, emission=1.1)

    if tid == "flag-in-the-fog":
        parts += [
            sphere((0, 0, z0 + 0.18), (0.68, 0.62, 0.28), m_green),
            cyl((-0.18, 0, z0 + 0.88), 0.06, 1.32, m_wood),
            sphere((-0.18, 0, z0 + 1.56), (0.11, 0.11, 0.11), m_gold),
            box((0.28, 0, z0 + 1.24), (0.86, 0.10, 0.48), m_coral, bevel=0.04),
            sphere((0.36, -0.35, z0 + 0.35), (0.28, 0.20, 0.18), m_white),
            sphere((-0.38, 0.25, z0 + 0.38), (0.24, 0.20, 0.16), m_white),
        ]
    elif tid == "spot-the-cub":
        # Adorable golden clay leopard cub head trophy
        parts += [
            sphere((0, 0, z0 + 0.72), (0.58, 0.52, 0.52), m_yellow),
            sphere((-0.44, 0.04, z0 + 1.12), (0.20, 0.14, 0.20), m_yellow),
            sphere((0.44, 0.04, z0 + 1.12), (0.20, 0.14, 0.20), m_yellow),
            sphere((-0.44, -0.05, z0 + 1.12), (0.11, 0.08, 0.11), m_pink),
            sphere((0.44, -0.05, z0 + 1.12), (0.11, 0.08, 0.11), m_pink),
            sphere((0, -0.45, z0 + 0.62), (0.24, 0.16, 0.18), m_cream),
            sphere((0, -0.56, z0 + 0.68), (0.09, 0.07, 0.07), m_pink),
            sphere((-0.22, -0.46, z0 + 0.80), (0.08, 0.07, 0.09), m_brown),
            sphere((0.22, -0.46, z0 + 0.80), (0.08, 0.07, 0.09), m_brown),
            # Spots on forehead
            sphere((0, -0.45, z0 + 1.05), (0.08, 0.05, 0.08), m_wood),
            sphere((-0.24, -0.36, z0 + 1.02), (0.07, 0.05, 0.07), m_wood),
            sphere((0.24, -0.36, z0 + 1.02), (0.07, 0.05, 0.07), m_wood),
            torus((0, 0, z0 + 0.22), 0.44, 0.10, m_teal),
        ]
    elif tid == "a-lot-of-dots":
        # Sculpted artist palette with 6 bright clay dots + brush
        parts += [
            cyl((0, 0, z0 + 0.72), 0.72, 0.14, m_cream, rot=(math.pi / 2.2, 0, 0), bevel=0.04),
            cyl((0.55, -0.05, z0 + 0.85), 0.06, 1.35, m_wood, rot=(0.2, 0.35, 0.1)),
            cone((0.80, -0.18, z0 + 1.48), 0.12, 0.02, 0.28, m_coral, rot=(0.2, 0.35, 0.1)),
        ]
        dot_cols = [m_coral, m_yellow, m_green, m_blue, m_purple, m_pink]
        for i, dc in enumerate(dot_cols):
            ang = i * (math.tau / 6) + 0.3
            parts.append(sphere((math.cos(ang) * 0.42, -0.10, z0 + 0.72 + math.sin(ang) * 0.40), (0.14, 0.09, 0.14), dc))
    elif tid == "the-big-tug":
        # Braided desert tug-rope knot + sunny star
        parts += [
            torus((-0.22, 0, z0 + 0.62), 0.36, 0.15, m_yellow, rot=(math.pi / 2, 0.4, 0.2)),
            torus((0.22, 0, z0 + 0.62), 0.36, 0.15, m_gold, rot=(math.pi / 2, -0.4, -0.2)),
            cyl((-0.55, 0, z0 + 0.36), 0.12, 0.45, m_yellow, rot=(0, 1.1, 0)),
            cyl((0.55, 0, z0 + 0.36), 0.12, 0.45, m_yellow, rot=(0, -1.1, 0)),
            star_5((0, -0.14, z0 + 1.24), 0.32, 0.15, 0.16, m_coral),
        ]
    elif tid == "one-hundred-steps":
        # Climbing stone steps + Nan's yellow red-roof cottage
        for s in range(4):
            parts.append(box((0, -0.48 + s * 0.16, z0 + 0.08 + s * 0.12), (0.62, 0.20, 0.12), m_stone, bevel=0.03))
        parts += [
            box((0, 0.14, z0 + 0.68), (0.82, 0.68, 0.64), m_yellow, bevel=0.07),
            cone((0, 0.14, z0 + 1.22), 0.70, 0.06, 0.54, m_red),
            box((0, -0.21, z0 + 0.56), (0.24, 0.06, 0.34), m_wood, bevel=0.02),
            box((0.28, 0.22, z0 + 1.32), (0.16, 0.16, 0.34), m_coral, bevel=0.02),
        ]
    elif tid == "mia-can-cook":
        # Ruby berry jam jar with cream cloth lid & red bow
        parts += [
            cyl((0, 0, z0 + 0.52), 0.50, 0.96, m_coral, bevel=0.09),
            cyl((0, 0, z0 + 1.04), 0.56, 0.22, m_cream, bevel=0.06),
            torus((0, 0, z0 + 0.92), 0.52, 0.07, m_red),
            sphere((-0.14, -0.54, z0 + 0.92), (0.14, 0.08, 0.10), m_red),
            sphere((0.14, -0.54, z0 + 0.92), (0.14, 0.08, 0.10), m_red),
            box((0, -0.49, z0 + 0.52), (0.42, 0.05, 0.32), m_cream, bevel=0.02),
            sphere((0, -0.52, z0 + 0.52), (0.10, 0.04, 0.11), m_red),
        ]
    elif tid == "camp-by-the-pond":
        # Glowing golden camp lantern on green lily pad
        parts += [
            cyl((0, 0, z0 + 0.06), 0.72, 0.10, m_green, bevel=0.03),
            cyl((0, 0, z0 + 0.22), 0.44, 0.22, m_wood, bevel=0.05),
            cyl((0, 0, z0 + 0.66), 0.36, 0.68, m_glow, bevel=0.06),
            cyl((0, 0, z0 + 1.08), 0.48, 0.18, m_wood, bevel=0.05),
            cone((0, 0, z0 + 1.28), 0.38, 0.10, 0.24, m_gold),
            torus((0, 0, z0 + 1.44), 0.22, 0.05, m_gold, rot=(math.pi / 2, 0, 0)),
        ]
    elif tid == "shop-by-the-ship":
        # Cute wooden sailboat on turquoise wave ring
        parts += [
            cyl((0, 0, z0 + 0.10), 0.70, 0.14, m_sky, bevel=0.04),
            box((0, 0, z0 + 0.34), (1.12, 0.54, 0.36), m_wood, bevel=0.12),
            cyl((0, 0, z0 + 0.96), 0.05, 1.15, m_wood),
            box((0.26, 0, z0 + 1.02), (0.64, 0.07, 0.74), m_cream, bevel=0.03),
            box((-0.20, 0, z0 + 0.94), (0.34, 0.07, 0.54), m_yellow, bevel=0.03),
            box((0.14, 0, z0 + 1.54), (0.34, 0.04, 0.16), m_coral, bevel=0.01),
        ]
    elif tid == "band-on-the-bench":
        # Festive red marching drum with crossed drumsticks
        parts += [
            cyl((0, 0, z0 + 0.54), 0.58, 0.78, m_red, bevel=0.05),
            torus((0, 0, z0 + 0.92), 0.59, 0.07, m_gold),
            torus((0, 0, z0 + 0.18), 0.59, 0.07, m_gold),
            cyl((0, 0, z0 + 0.95), 0.55, 0.06, m_cream, bevel=0.02),
            cyl((-0.05, 0, z0 + 1.14), 0.04, 1.15, m_wood, rot=(0.25, 1.18, 0.4)),
            cyl((0.05, 0, z0 + 1.14), 0.04, 1.15, m_wood, rot=(0.25, -1.18, -0.4)),
            sphere((0.46, -0.18, z0 + 1.32), (0.08, 0.08, 0.08), m_cream),
            sphere((-0.46, -0.18, z0 + 1.32), (0.08, 0.08, 0.08), m_cream),
        ]
    elif tid == "cake-by-the-lake":
        # Two-tier frosted birthday cake with glowing candle
        parts += [
            cyl((0, 0, z0 + 0.28), 0.62, 0.52, m_pink, bevel=0.06),
            torus((0, 0, z0 + 0.54), 0.60, 0.08, m_cream),
            cyl((0, 0, z0 + 0.76), 0.44, 0.44, m_cream, bevel=0.06),
            torus((0, 0, z0 + 0.98), 0.42, 0.07, m_pink),
            cyl((0, 0, z0 + 1.20), 0.06, 0.36, m_sky, bevel=0.02),
            sphere((0, 0, z0 + 1.46), (0.09, 0.09, 0.14), m_glow),
        ]
        for i in range(6):
            ang = i * (math.tau / 6)
            parts.append(sphere((math.cos(ang) * 0.34, math.sin(ang) * 0.34, z0 + 1.04), (0.08, 0.08, 0.08), m_coral if i % 2 == 0 else m_yellow))
    elif tid == "tune-at-home":
        # Sculpted golden musical note rising from a fluffy cloud
        parts += [
            sphere((0, 0, z0 + 0.22), (0.52, 0.36, 0.24), m_cream),
            sphere((-0.36, 0, z0 + 0.18), (0.32, 0.28, 0.20), m_cream),
            sphere((0.36, 0, z0 + 0.18), (0.32, 0.28, 0.20), m_cream),
            sphere((-0.28, 0, z0 + 0.62), (0.22, 0.16, 0.18), m_gold),
            sphere((0.28, 0, z0 + 0.50), (0.22, 0.16, 0.18), m_gold),
            cyl((-0.12, 0, z0 + 1.02), 0.06, 0.86, m_gold),
            cyl((0.44, 0, z0 + 0.92), 0.06, 0.86, m_gold),
            box((0.16, 0, z0 + 1.38), (0.64, 0.12, 0.16), m_gold, rot=(0, -0.18, 0), bevel=0.03),
        ]
    elif tid == "prince-on-stage":
        # Royal purple pillow + gold star crown
        parts += [
            box((0, 0, z0 + 0.24), (1.02, 0.92, 0.38), m_purple, bevel=0.14),
            cyl((0, 0, z0 + 0.66), 0.44, 0.38, m_gold, bevel=0.04),
            torus((0, 0, z0 + 0.50), 0.45, 0.07, m_gold),
        ]
        for i in range(6):
            ang = i * (math.tau / 6)
            parts.append(cone((math.cos(ang) * 0.40, math.sin(ang) * 0.40, z0 + 0.98), 0.14, 0.02, 0.32, m_gold))
            parts.append(sphere((math.cos(ang) * 0.40, math.sin(ang) * 0.40, z0 + 1.15), (0.07, 0.07, 0.07), m_coral if i % 2 == 0 else m_sky))
    elif tid == "sunset-picnic":
        # Cute clay windmill with 4 angled wooden sails
        parts += [
            cone((0, 0.08, z0 + 0.64), 0.46, 0.28, 1.24, m_cream),
            cone((0, 0.08, z0 + 1.38), 0.34, 0.05, 0.36, m_coral),
            box((0, -0.30, z0 + 0.24), (0.24, 0.08, 0.38), m_wood, bevel=0.02),
            sphere((0, -0.34, z0 + 1.06), (0.14, 0.14, 0.14), m_gold),
        ]
        for k in range(4):
            ang = 0.45 + k * (math.pi / 2)
            parts.append(box((math.cos(ang) * 0.42, -0.34, z0 + 1.06 + math.sin(ang) * 0.42), (0.76, 0.07, 0.18), m_wood, rot=(0, -ang, 0), bevel=0.02))
    elif tid == "sunny-bridge-fair":
        # Arched wooden garden footbridge with yellow sun crest
        parts += [
            cyl((0, 0, z0 + 0.08), 0.72, 0.12, m_sky, bevel=0.03),
            torus((0, 0, z0 + 0.05), 0.62, 0.16, m_wood, rot=(math.pi / 2, 0, 0)),
            box((0, 0, z0 + 0.64), (0.95, 0.56, 0.14), m_wood, bevel=0.04),
            cyl((-0.44, -0.24, z0 + 0.88), 0.06, 0.44, m_coral),
            cyl((0.44, -0.24, z0 + 0.88), 0.06, 0.44, m_coral),
            cyl((-0.44, 0.24, z0 + 0.88), 0.06, 0.44, m_coral),
            cyl((0.44, 0.24, z0 + 0.88), 0.06, 0.44, m_coral),
            star_5((0, -0.26, z0 + 1.20), 0.28, 0.14, 0.12, m_yellow),
        ]
    elif tid == "stars-at-the-farm":
        # Classic red barn with gleaming golden star on gable
        parts += [
            box((0, 0, z0 + 0.46), (1.02, 0.84, 0.84), m_red, bevel=0.07),
            cone((0, 0, z0 + 1.12), 0.82, 0.08, 0.54, m_wood),
            box((0, -0.44, z0 + 0.36), (0.44, 0.06, 0.52), m_cream, bevel=0.02),
            star_5((0, -0.48, z0 + 0.86), 0.22, 0.10, 0.10, m_gold),
            star_5((0, 0, z0 + 1.54), 0.24, 0.11, 0.12, m_glow),
        ]
    elif tid == "rain-train-to-the-beach":
        # Adorable teal & coral clay steam train engine
        parts += [
            box((0, 0, z0 + 0.26), (1.28, 0.56, 0.18), m_wood, bevel=0.04),
            cyl((-0.22, 0, z0 + 0.62), 0.30, 0.78, m_teal, rot=(0, math.pi / 2, 0), bevel=0.05),
            box((0.32, 0, z0 + 0.72), (0.50, 0.58, 0.68), m_coral, bevel=0.06),
            box((0.32, 0, z0 + 1.10), (0.58, 0.64, 0.12), m_yellow, bevel=0.03),
            cyl((-0.44, 0, z0 + 0.96), 0.11, 0.38, m_yellow),
            sphere((-0.44, 0, z0 + 1.32), (0.18, 0.16, 0.15), m_white),
            sphere((-0.26, 0, z0 + 1.48), (0.13, 0.12, 0.12), m_white),
        ]
        for wx in [-0.42, 0.0, 0.40]:
            parts.append(cyl((wx, -0.30, z0 + 0.18), 0.16, 0.08, m_gold, rot=(math.pi / 2, 0, 0)))
            parts.append(cyl((wx, 0.30, z0 + 0.18), 0.16, 0.08, m_gold, rot=(math.pi / 2, 0, 0)))
    elif tid == "moonlight-pie-camp":
        # Golden lattice berry pie in terracotta dish + glowing moon
        parts += [
            cone((0, 0, z0 + 0.24), 0.54, 0.68, 0.38, m_coral),
            cyl((0, 0, z0 + 0.44), 0.58, 0.12, m_purple, bevel=0.03),
            torus((0, 0, z0 + 0.48), 0.60, 0.09, m_yellow),
            box((0, 0, z0 + 0.50), (1.02, 0.10, 0.06), m_yellow, bevel=0.02),
            box((0, 0, z0 + 0.50), (0.10, 1.02, 0.06), m_yellow, bevel=0.02),
            sphere((0, 0.12, z0 + 1.12), (0.34, 0.14, 0.34), m_glow),
        ]
    elif tid == "crown-at-the-fair":
        # Golden braided harvest straw crown + bright sky-blue feather
        parts += [
            torus((0, 0, z0 + 0.36), 0.54, 0.16, m_yellow),
            torus((0, 0, z0 + 0.58), 0.50, 0.12, m_gold),
            sphere((0.22, 0, z0 + 1.18), (0.22, 0.10, 0.52), m_sky),
            cyl((0.18, 0, z0 + 1.05), 0.03, 0.95, m_cream, rot=(0, -0.15, 0)),
        ]
        for i in range(5):
            ang = i * (math.tau / 5)
            parts.append(sphere((math.cos(ang) * 0.48, math.sin(ang) * 0.48, z0 + 0.72), (0.10, 0.10, 0.10), m_coral))
    elif tid == "castle-on-the-cliff":
        # 3-turret fairytale stone castle on coastal green cliff
        parts += [
            cyl((0, 0, z0 + 0.10), 0.72, 0.18, m_green, bevel=0.04),
            box((0, 0, z0 + 0.52), (0.86, 0.72, 0.72), m_stone, bevel=0.06),
            box((0, -0.37, z0 + 0.38), (0.28, 0.06, 0.40), m_wood, bevel=0.02),
            sphere((0.06, -0.41, z0 + 0.38), (0.04, 0.04, 0.04), m_gold),
        ]
        for tx, ty, th in [(-0.42, -0.28, 0.96), (0.42, -0.28, 0.96), (0.0, 0.24, 1.24)]:
            parts.append(cyl((tx, ty, z0 + 0.16 + th * 0.5), 0.20, th, m_stone))
            parts.append(cone((tx, ty, z0 + 0.16 + th + 0.22), 0.26, 0.02, 0.44, m_coral))
    elif tid == "star-island-parade":
        # Grand Finale 6-color clay rainbow arch + fluffy clouds + golden star!
        rb_cols = ["#e75b55", "#f39c4b", "#f6d254", "#66bc73", "#58a4e6", "#9d76d4"]
        for i, hx in enumerate(rb_cols):
            parts.append(torus((0, 0, z0 + 0.34), 0.78 - i * 0.075, 0.045, make_mat(f"TRB_{i}", hx), rot=(math.pi / 2, 0, 0)))
        parts += [
            sphere((-0.62, 0, z0 + 0.26), (0.28, 0.24, 0.22), m_white),
            sphere((0.62, 0, z0 + 0.26), (0.28, 0.24, 0.22), m_white),
            star_5((0, -0.10, z0 + 1.28), 0.26, 0.12, 0.12, m_gold),
        ]
    elif tid == "secret-of-the-lighthouse":
        # Striped coastal lighthouse with glowing golden beacon lantern
        parts += [
            cyl((0, 0, z0 + 0.10), 0.72, 0.18, m_stone, bevel=0.05),
            cyl((0, 0, z0 + 0.36), 0.38, 0.38, m_white),
            cyl((0, 0, z0 + 0.70), 0.33, 0.32, m_red),
            cyl((0, 0, z0 + 1.00), 0.28, 0.30, m_white),
            cyl((0, 0, z0 + 1.20), 0.34, 0.08, m_stone),
            cyl((0, 0, z0 + 1.40), 0.22, 0.32, m_glow),
            cone((0, 0, z0 + 1.72), 0.28, 0.03, 0.34, m_red),
            sphere((0, 0, z0 + 1.92), (0.07, 0.07, 0.07), m_gold),
        ]
    elif tid == "the-clockwork-owl":
        # Cute round brass & terracotta clockwork owl with big golden gear eyes
        m_bronze = make_mat("TBronze", "#b97942", roughness=0.45, metallic=0.22)
        parts += [
            sphere((0, 0, z0 + 0.62), (0.50, 0.44, 0.58), m_bronze),
            sphere((0, -0.22, z0 + 0.56), (0.34, 0.26, 0.36), m_cream),
            sphere((-0.44, 0, z0 + 0.56), (0.18, 0.26, 0.36), m_wood),
            sphere((0.44, 0, z0 + 0.56), (0.18, 0.26, 0.36), m_wood),
            cone((-0.26, 0, z0 + 1.18), 0.14, 0.02, 0.26, m_wood, rot=(0, 0.28, 0)),
            cone((0.26, 0, z0 + 1.18), 0.14, 0.02, 0.26, m_wood, rot=(0, -0.28, 0)),
            torus((-0.20, -0.38, z0 + 0.80), 0.16, 0.045, m_gold, rot=(math.pi / 2, 0, 0)),
            torus((0.20, -0.38, z0 + 0.80), 0.16, 0.045, m_gold, rot=(math.pi / 2, 0, 0)),
            sphere((-0.20, -0.40, z0 + 0.80), (0.07, 0.06, 0.07), m_wood),
            sphere((0.20, -0.40, z0 + 0.80), (0.07, 0.06, 0.07), m_wood),
            cone((0, -0.46, z0 + 0.66), 0.10, 0.02, 0.18, m_yellow, rot=(-math.pi / 2, 0, 0)),
            torus((0, 0.44, z0 + 0.66), 0.22, 0.05, m_gold, rot=(math.pi / 2, 0, 0)),
        ]
    elif tid == "echo-in-the-crystal-cave":
        # Radiant cluster of faceted glowing amethyst & aqua crystals on stone rock
        m_aqua = make_mat("TAqua", "#7ee0f2", roughness=0.22, emission=0.8)
        m_amethyst = make_mat("TAmethyst", "#9b7be6", roughness=0.26, emission=0.6)
        parts += [
            sphere((0, 0, z0 + 0.22), (0.68, 0.56, 0.28), m_stone),
            cone((0.0, 0.0, z0 + 0.92), 0.26, 0.03, 1.28, m_aqua, verts=6),
            cone((-0.34, -0.10, z0 + 0.72), 0.20, 0.02, 0.96, m_amethyst, rot=(0.12, -0.32, 0), verts=6),
            cone((0.36, -0.06, z0 + 0.66), 0.19, 0.02, 0.88, m_pink, rot=(0.10, 0.34, 0), verts=6),
            cone((0.06, 0.26, z0 + 0.78), 0.18, 0.02, 0.98, m_amethyst, rot=(-0.25, 0.08, 0), verts=6),
            star_5((0, -0.22, z0 + 1.56), 0.16, 0.07, 0.08, m_gold),
        ]
    elif tid == "the-midnight-bakery-race":
        # Plump golden clay croissant on ceramic plate + mini white chef hat
        m_crust = make_mat("TCrust", "#e8a541")
        parts += [
            cyl((0, 0, z0 + 0.10), 0.72, 0.10, m_white),
            sphere((0, 0, z0 + 0.38), (0.36, 0.30, 0.28), m_crust),
            sphere((-0.32, -0.08, z0 + 0.32), (0.28, 0.24, 0.22), m_crust),
            sphere((0.32, -0.08, z0 + 0.32), (0.28, 0.24, 0.22), m_crust),
            sphere((-0.56, -0.24, z0 + 0.24), (0.18, 0.16, 0.15), m_yellow),
            sphere((0.56, -0.24, z0 + 0.24), (0.18, 0.16, 0.15), m_yellow),
            cyl((0, 0, z0 + 0.82), 0.26, 0.30, m_white),
            sphere((0, 0, z0 + 1.08), (0.34, 0.32, 0.24), m_white),
            sphere((-0.20, 0, z0 + 1.06), (0.20, 0.20, 0.18), m_white),
            sphere((0.20, 0, z0 + 1.06), (0.20, 0.20, 0.18), m_white),
        ]
    elif tid == "snow-fox-express":
        # Crisp snowy-white & crimson alpine express locomotive
        parts += [
            box((0, 0, z0 + 0.26), (1.28, 0.56, 0.18), m_stone, bevel=0.04),
            cyl((-0.22, 0, z0 + 0.62), 0.30, 0.78, m_white, rot=(0, math.pi / 2, 0), bevel=0.05),
            box((0.32, 0, z0 + 0.72), (0.50, 0.58, 0.68), m_red, bevel=0.06),
            box((0.32, 0, z0 + 1.10), (0.58, 0.64, 0.12), m_white, bevel=0.03),
            cyl((-0.44, 0, z0 + 0.96), 0.11, 0.38, m_gold),
            sphere((-0.62, 0, z0 + 0.64), (0.12, 0.12, 0.12), m_glow),
            sphere((-0.44, 0, z0 + 1.32), (0.18, 0.16, 0.15), m_sky),
        ]
        for wx in [-0.42, 0.0, 0.40]:
            parts.append(cyl((wx, -0.30, z0 + 0.18), 0.16, 0.08, m_gold, rot=(math.pi / 2, 0, 0)))
            parts.append(cyl((wx, 0.30, z0 + 0.18), 0.16, 0.08, m_gold, rot=(math.pi / 2, 0, 0)))
    elif tid == "garden-of-giant-pumpkins":
        # Giant ribbed clay orange prize pumpkin + curly green stem & leaf
        m_pump = make_mat("TPumpkin", "#ef832c")
        for k in range(6):
            ang = k * (math.pi / 3)
            parts.append(sphere((math.cos(ang) * 0.24, math.sin(ang) * 0.24, z0 + 0.54), (0.42, 0.42, 0.48), m_pump))
        parts += [
            cyl((0, 0, z0 + 1.08), 0.10, 0.34, m_green, rot=(0.24, 0.18, 0)),
            sphere((0.32, -0.18, z0 + 0.98), (0.26, 0.16, 0.08), m_green),
            star_5((0, -0.58, z0 + 0.54), 0.20, 0.09, 0.08, m_gold),
        ]
    elif tid == "coral-reef-postal-boat":
        # Turquoise & yellow coral postal boat with clay envelope & pink coral
        parts += [
            cyl((0, 0, z0 + 0.08), 0.72, 0.12, m_sky),
            box((0, 0, z0 + 0.30), (1.16, 0.54, 0.32), m_teal, bevel=0.09),
            box((0.06, 0, z0 + 0.62), (0.56, 0.42, 0.36), m_yellow, bevel=0.06),
            box((-0.34, 0, z0 + 0.62), (0.32, 0.08, 0.24), m_white, bevel=0.02),
            sphere((-0.34, -0.05, z0 + 0.62), (0.06, 0.04, 0.06), m_red),
            cyl((0.46, 0.20, z0 + 0.32), 0.08, 0.44, m_pink, rot=(0.2, 0.25, 0)),
            sphere((0.52, 0.24, z0 + 0.54), (0.12, 0.12, 0.12), m_pink),
        ]
    elif tid == "paper-plane-olympics":
        # Sculpted white clay paper glider soaring over a golden ring & cloud puff
        parts += [
            sphere((0, 0, z0 + 0.22), (0.52, 0.36, 0.24), m_white),
            sphere((-0.34, 0, z0 + 0.18), (0.32, 0.26, 0.20), m_white),
            sphere((0.34, 0, z0 + 0.18), (0.32, 0.26, 0.20), m_white),
            torus((0, 0, z0 + 0.78), 0.54, 0.06, m_gold, rot=(math.pi / 2, 0, 0)),
            cone((0, -0.04, z0 + 0.86), 0.48, 0.02, 1.18, m_cream, rot=(math.pi / 2 - 0.34, 0, -0.35), verts=3),
            box((0, 0, z0 + 0.82), (0.16, 0.76, 0.08), m_coral, rot=(0.34, 0, -0.35), bevel=0.02),
        ]
    elif tid == "shadow-puppet-theater":
        # Miniature crimson velvet shadow-puppet stage with glowing golden screen & silhouette star
        parts += [
            box((0, 0, z0 + 0.16), (1.18, 0.68, 0.24), m_wood, bevel=0.05),
            box((0, 0.06, z0 + 0.68), (0.86, 0.12, 0.76), m_glow, bevel=0.03),
            box((-0.48, -0.05, z0 + 0.68), (0.22, 0.24, 0.82), m_red, bevel=0.04),
            box((0.48, -0.05, z0 + 0.68), (0.22, 0.24, 0.82), m_red, bevel=0.04),
            box((0, 0, z0 + 1.16), (1.24, 0.38, 0.22), m_red, bevel=0.05),
            star_5((0, -0.04, z0 + 0.68), 0.22, 0.10, 0.06, m_wood),
            star_5((0, -0.14, z0 + 1.38), 0.18, 0.08, 0.08, m_gold),
        ]

    return parts


def setup_studio():
    # Camera
    cam_d = bpy.data.cameras.new("TrophyCam")
    cam_d.lens = 50.0
    cam = bpy.data.objects.new("TrophyCam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector((0.0, -4.35, 1.95))
    cam.rotation_euler = (Vector((0.0, 0.0, 0.96)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    def add_light(name, loc, target, energy, size, hx):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = hex_to_rgba(hx)[:3]
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()
        return lo

    add_light("Key", (-3.5, -3.5, 4.5), (0, 0, 0.9), 185, 3.0, "#fff4df")
    add_light("Fill", (3.8, -2.5, 2.8), (0, 0, 0.9), 75, 4.0, "#bfe8e6")
    add_light("Rim", (0.5, 4.2, 3.8), (0, 0, 0.9), 95, 3.5, "#ffe0b8")

    # Warm cream #faf4e6 world background
    w = bpy.data.worlds.new("StudioWorld")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = hex_to_rgba("#faf4e6")
    bg.inputs["Strength"].default_value = 0.42

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.render.resolution_x = 320
    scene.render.resolution_y = 320
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
    scene.view_settings.exposure = 0.0
    return cam


def main():
    import sys
    only_missing = "--only-missing" in sys.argv
    total = len(TROPHIES)
    catalog = []
    for idx, t in enumerate(TROPHIES, start=1):
        glb_path = os.path.join(GLB_DIR, f"{t['id']}.glb")
        webp_path = os.path.join(IMG_DIR, f"{t['id']}.webp")

        if only_missing and os.path.exists(glb_path) and os.path.exists(webp_path):
            print(f"[{idx:02d}/{total}] {t['id']}: skipped (already exists)")
        else:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            setup_studio()
            parts = build_trophy_model(t["id"], t["season"])

            # Select ONLY trophy mesh parts for GLB export
            bpy.ops.object.select_all(action="DESELECT")
            for obj in parts:
                obj.select_set(True)
            bpy.context.view_layer.objects.active = parts[0]

            bpy.ops.export_scene.gltf(
                filepath=glb_path,
                export_format="GLB",
                use_selection=True,
                export_apply=True,
                export_texcoords=False,
                export_normals=True,
                export_materials="EXPORT",
            )

            # Render studio preview WebP on warm #faf4e6 cream card
            png_path = os.path.join(IMG_DIR, f"_{t['id']}.png")
            bpy.context.scene.render.filepath = png_path
            bpy.ops.render.render(write_still=True)

            subprocess.run(
                [
                    "/opt/pyenv/shims/python3",
                    "-c",
                    "import sys; from PIL import Image; "
                    "fg=Image.open(sys.argv[1]).convert('RGBA'); "
                    "bg=Image.new('RGBA', fg.size, (250,244,230,255)); "
                    "Image.alpha_composite(bg, fg).convert('RGB').save(sys.argv[2], 'WEBP', quality=86)",
                    png_path,
                    webp_path,
                ],
                check=True,
            )
            os.remove(png_path)

            glb_kb = round(os.path.getsize(glb_path) / 1024, 1)
            img_kb = round(os.path.getsize(webp_path) / 1024, 1)
            print(f"[{idx:02d}/{total}] {t['id']}: GLB {glb_kb} KB, WebP {img_kb} KB")

        catalog.append({
            "index": idx,
            "id": t["id"],
            "name": t["name"],
            "nameZh": t["nameZh"],
            "season": t["season"],
            "model": f"models/trophies/{t['id']}.glb",
            "thumb": f"images/trophies/{t['id']}.webp",
        })

    cat_path = os.path.join(IMG_DIR, "catalog.json")
    with open(cat_path, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
    print(f"Wrote {cat_path} ({len(catalog)} trophies)")


if __name__ == "__main__":
    main()
