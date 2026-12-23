"""
Blender 4.0 headless script: Render Season 3 "Starlight Horizon Island" 2.5D soft-clay diorama map.

Outputs:
  - app/public/images/island/map-s3-day.webp    (1280x800 sunlit archipelago)
  - app/public/images/island/map-s3-sunset.webp (1280x800 twilight lantern archipelago)
  - app/public/images/island/landmarks-s3.json  (exact projected 2D anchor coords x%, y% for Stories 21-29)

Run:
  blender --background --python app/scripts/blender/render_island_s3.py
"""
import json
import math
import os
import random
import subprocess
import bpy
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "app", "public", "images", "island")
os.makedirs(OUT_DIR, exist_ok=True)

random.seed(99)

# Season 3 (Stories 21-29) arranged along a scenic arc across Starlight Horizon Island
LANDMARKS_S3 = [
    {"index": 21, "id": "secret-of-the-lighthouse", "season": 3, "kind": "lighthouse",     "pos": (-8.4,  2.8), "zone": "Lighthouse Point"},
    {"index": 22, "id": "the-clockwork-owl",        "season": 3, "kind": "clockwork_shop", "pos": (-6.6, -2.0), "zone": "Clockwork Workshop"},
    {"index": 23, "id": "echo-in-the-crystal-cave", "season": 3, "kind": "crystal_cave",   "pos": (-3.2,  3.5), "zone": "Crystal Cave"},
    {"index": 24, "id": "the-midnight-bakery-race", "season": 3, "kind": "bakery",         "pos": (-1.6, -1.6), "zone": "Midnight Bakery"},
    {"index": 25, "id": "snow-fox-express",         "season": 3, "kind": "snow_express",   "pos": ( 1.6,  3.9), "zone": "Snow Fox Peak"},
    {"index": 26, "id": "garden-of-giant-pumpkins", "season": 3, "kind": "pumpkin_patch",  "pos": ( 2.5, -2.6), "zone": "Pumpkin Garden"},
    {"index": 27, "id": "coral-reef-postal-boat",   "season": 3, "kind": "coral_post",     "pos": ( 6.2, -3.5), "zone": "Coral Post Bay"},
    {"index": 28, "id": "paper-plane-olympics",     "season": 3, "kind": "plane_hill",     "pos": ( 6.4,  2.8), "zone": "Windy Hilltop"},
    {"index": 29, "id": "shadow-puppet-theater",    "season": 3, "kind": "shadow_theater", "pos": ( 8.8, -0.3), "zone": "Puppet Theater"},
]

MAT_CACHE = {}


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MAT_CACHE.clear()


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0

    def to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (to_lin(r), to_lin(g), to_lin(b), alpha)


def make_clay_mat(name, hex_color, roughness=0.62, metallic=0.0, bump_strength=0.07, emission=0.0):
    if name in MAT_CACHE:
        return MAT_CACHE[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    rgba = hex_to_rgba(hex_color)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.08
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.35

    if emission > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = rgba
            bsdf.inputs["Emission Strength"].default_value = emission

    if bump_strength > 0:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 18.0
        noise.inputs["Detail"].default_value = 4.0
        noise.inputs["Roughness"].default_value = 0.55
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.03
        nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    MAT_CACHE[name] = mat
    return mat


def make_water_mat():
    mat = bpy.data.materials.new(name="S3OceanWater")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.4
    noise.inputs["Detail"].default_value = 3.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    # Rich sapphire-teal horizon ocean
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.22
    ramp.color_ramp.elements[0].color = hex_to_rgba("#1f7e9c")
    ramp.color_ramp.elements[1].position = 0.80
    ramp.color_ramp.elements[1].color = hex_to_rgba("#46b6c4")
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.25
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.35
        bsdf.inputs["Coat Roughness"].default_value = 0.12

    wave_noise = nt.nodes.new("ShaderNodeTexNoise")
    wave_noise.inputs["Scale"].default_value = 6.5
    wave_noise.inputs["Detail"].default_value = 2.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.06
    nt.links.new(tc.outputs["Object"], wave_noise.inputs["Vector"])
    nt.links.new(wave_noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def smooth_obj(obj, subsurf=1):
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf


def set_mat(obj, mat):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


def add_sphere(loc, scale, mat, subsurf=1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=1.0, location=loc)
    o = bpy.context.active_object
    o.scale = scale
    set_mat(o, mat)
    smooth_obj(o, subsurf)
    return o


def add_box(loc, scale, mat, rot=(0, 0, 0), bevel=0.12):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = scale
    set_mat(o, mat)
    if bevel > 0:
        b = o.modifiers.new("Bevel", "BEVEL")
        b.width = min(bevel, min(scale) * 0.35)
        b.segments = 3
    smooth_obj(o, 0)
    return o


def add_cyl(loc, r, h, mat, rot=(0, 0, 0), bevel=0.04, verts=20):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    set_mat(o, mat)
    if bevel > 0:
        b = o.modifiers.new("Bevel", "BEVEL")
        b.width = min(bevel, r * 0.35, h * 0.35)
        b.segments = 2
    smooth_obj(o, 0)
    return o


def add_cone(loc, r1, r2, h, mat, rot=(0, 0, 0), verts=20):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    set_mat(o, mat)
    smooth_obj(o, 1)
    return o


def island_height(x, y):
    """Organic crescent archipelago with snowy northern peak, crystal cliffs, and coral bay."""
    nx = x / 10.8
    ny = y / 5.9
    angle = math.atan2(ny, nx)
    wobble = 0.10 * math.sin(angle * 3.0 - 0.5) + 0.06 * math.cos(angle * 4.0 + 0.8)
    r = math.sqrt(nx * nx + ny * ny) - wobble

    if r >= 1.05:
        return -0.35

    edge = max(0.0, min(1.0, (1.05 - r) / 0.24))
    base = -0.35 + 0.85 * (edge * edge * (3 - 2 * edge))

    def bump(cx, cy, rad, amp):
        d2 = (x - cx) ** 2 + (y - cy) ** 2
        return amp * math.exp(-d2 / (2.0 * rad * rad))

    h = base
    h += bump(-8.4, 2.8, 1.9, 0.92)   # Lighthouse headland
    h += bump(-3.2, 3.5, 2.0, 1.05)   # Crystal Cave mountain
    h += bump( 1.6, 3.9, 2.1, 1.30)   # Snow Fox alpine peak
    h += bump( 6.4, 2.8, 1.8, 0.98)   # Windy Paper-Plane Hilltop
    # Coral bay dip in south-east
    h -= bump( 6.2, -3.5, 1.6, 0.42)
    return max(-0.35, h)


def add_clay_tree(x, y, scale=1.0, snowy=False, autumn=False):
    z = island_height(x, y)
    if z < 0.18:
        return
    trunk_mat = make_clay_mat("Trunk", "#8a5a3c")
    add_cyl((x, y, z + 0.25 * scale), 0.10 * scale, 0.52 * scale, trunk_mat, bevel=0.02, verts=12)
    if snowy:
        c1 = make_clay_mat("SnowPine", "#5e9e82")
        c2 = make_clay_mat("SnowCap", "#f4f8fc")
        add_cone((x, y, z + 0.68 * scale), 0.42 * scale, 0.06 * scale, 0.68 * scale, c1)
        add_cone((x, y, z + 1.04 * scale), 0.28 * scale, 0.03 * scale, 0.45 * scale, c2)
    elif autumn:
        fol = make_clay_mat("AutumnLeaf", "#e5964e")
        add_sphere((x, y, z + 0.72 * scale), (0.38 * scale, 0.36 * scale, 0.34 * scale), fol)
    else:
        fol = make_clay_mat("S3Leaf", "#5ca874")
        add_sphere((x, y, z + 0.72 * scale), (0.38 * scale, 0.36 * scale, 0.35 * scale), fol)


def build_island_terrain():
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=40, y_subdivisions=28, size=56.0, location=(0, 0, -0.05))
    ocean = bpy.context.active_object
    ocean.name = "Ocean"
    set_mat(ocean, make_water_mat())
    smooth_obj(ocean, 0)

    # Foam rim ovals around coastline
    foam_mat = make_clay_mat("Foam", "#f5fbfa", roughness=0.55, bump_strength=0.03)
    for k in range(34):
        ang = (k / 34.0) * math.tau
        wob = 0.10 * math.sin(ang * 3.0 - 0.5) + 0.06 * math.cos(ang * 4.0 + 0.8)
        rr = 1.00 + wob
        fx = math.cos(ang) * 10.8 * rr
        fy = math.sin(ang) * 5.9 * rr
        add_sphere((fx, fy, -0.04), (0.82, 0.50, 0.09), foam_mat, subsurf=0)

    bpy.ops.mesh.primitive_grid_add(x_subdivisions=96, y_subdivisions=64, size=25.0, location=(0, 0, 0))
    isle = bpy.context.active_object
    isle.name = "StarlightHorizonIsland"
    isle.scale = (1.0, 0.60, 1.0)
    bpy.ops.object.transform_apply(scale=True)

    mesh = isle.data
    vcol = mesh.color_attributes.new(name="TerrainCol", type="FLOAT_COLOR", domain="POINT")

    c_sand = hex_to_rgba("#e2c794")
    c_grass = hex_to_rgba("#5fae73")
    c_meadow = hex_to_rgba("#76bf7c")
    c_snow = hex_to_rgba("#edf5fa")
    c_slate = hex_to_rgba("#8a9ab5")
    c_pumpkin = hex_to_rgba("#92b85f")
    c_coral_sand = hex_to_rgba("#f0c6b4")

    for i, v in enumerate(mesh.vertices):
        x, y = v.co.x, v.co.y
        z = island_height(x, y)
        v.co.z = z

        col = list(c_grass)
        if z < 0.22:
            col = list(c_coral_sand if (x > 3.8 and y < -1.4) else c_sand)
        elif -0.8 < x < 4.2 and y > 1.8 and z > 0.95:
            col = list(c_snow)
        elif -5.6 < x < -1.0 and y > 1.5 and z > 0.85:
            col = list(c_slate)
        elif 0.4 < x < 4.8 and -4.4 < y < -0.8:
            col = list(c_pumpkin)
        elif z > 0.82:
            col = list(c_meadow)
        vcol.data[i].color = tuple(col)

    mat = bpy.data.materials.new("S3TerrainMat")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "TerrainCol"
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.85
    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.25
    nt.links.new(attr.outputs["Color"], mix_ao.inputs["A"])
    nt.links.new(ao.outputs["AO"], mix_ao.inputs["B"])
    nt.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.72

    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 26.0
    noise.inputs["Detail"].default_value = 4.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    set_mat(isle, mat)
    smooth_obj(isle, 0)

    # Stepping-stone trail linking S21 -> S29
    stone_mat = make_clay_mat("TrailStone", "#f0e1bf", roughness=0.70, bump_strength=0.05)
    for i in range(len(LANDMARKS_S3) - 1):
        x0, y0 = LANDMARKS_S3[i]["pos"]
        x1, y1 = LANDMARKS_S3[i + 1]["pos"]
        dist = math.hypot(x1 - x0, y1 - y0)
        steps = max(5, int(dist * 2.1))
        for s in range(1, steps):
            t = s / steps
            px = x0 + (x1 - x0) * t
            py = y0 + (y1 - y0) * t
            pz = island_height(px, py)
            if pz > 0.08:
                add_cyl((px, py, pz + 0.03), 0.18, 0.07, stone_mat, bevel=0.02, verts=12)


def build_landmark(lm):
    x, y = lm["pos"]
    z = max(0.24, island_height(x, y))
    kind = lm["kind"]

    m_cream = make_clay_mat("ClayCream", "#faf3e3")
    m_coral = make_clay_mat("ClayCoral", "#e5654e")
    m_red = make_clay_mat("ClayRed", "#d94b45")
    m_yellow = make_clay_mat("ClayYellow", "#f3c44b")
    m_orange = make_clay_mat("ClayOrange", "#ed8534")
    m_teal = make_clay_mat("ClayTeal", "#53b8b0")
    m_blue = make_clay_mat("ClayBlue", "#5c9ce0")
    m_purple = make_clay_mat("ClayPurple", "#8e73cc")
    m_pink = make_clay_mat("ClayPink", "#eb86a4")
    m_wood = make_clay_mat("ClayWood", "#986340")
    m_stone = make_clay_mat("ClayStone", "#a8a39a")
    m_green = make_clay_mat("ClayGreen", "#58a866")
    m_gold = make_clay_mat("ClayGold", "#e6b138", roughness=0.35, metallic=0.28)
    m_glow = make_clay_mat("ClayGlow", "#fff0a8", roughness=0.30, emission=3.0)
    m_white = make_clay_mat("ClayWhite", "#ffffff")
    m_crystal = make_clay_mat("ClayCrystal", "#99e0f5", roughness=0.22, emission=1.1)

    add_cyl((x, y, z + 0.03), 0.78, 0.08, make_clay_mat("PadSand", "#f2e4c4"), bevel=0.03)

    if kind == "lighthouse":
        add_cyl((x, y, z + 0.42), 0.36, 0.56, m_cream)
        add_cyl((x, y, z + 0.88), 0.30, 0.40, m_red)
        add_cyl((x, y, z + 1.24), 0.25, 0.36, m_cream)
        add_cyl((x, y, z + 1.56), 0.22, 0.30, m_glow)
        add_cone((x, y, z + 1.88), 0.28, 0.03, 0.36, m_red)
    elif kind == "clockwork_shop":
        add_box((x, y, z + 0.44), (1.02, 0.82, 0.72), m_wood, bevel=0.08)
        add_cone((x, y, z + 1.02), 0.82, 0.08, 0.54, m_teal)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.30, minor_radius=0.07, location=(x, y - 0.44, z + 0.52), rotation=(math.pi / 2, 0, 0))
        gear = bpy.context.active_object
        set_mat(gear, m_gold)
        smooth_obj(gear, 1)
        add_sphere((x + 0.44, y - 0.16, z + 0.96), (0.20, 0.18, 0.22), m_gold)
    elif kind == "crystal_cave":
        add_sphere((x, y + 0.12, z + 0.54), (0.86, 0.68, 0.64), m_stone)
        add_cone((x - 0.34, y - 0.36, z + 0.56), 0.16, 0.02, 0.72, m_purple, rot=(0.2, -0.18, 0))
        add_cone((x + 0.18, y - 0.42, z + 0.64), 0.18, 0.02, 0.86, m_crystal, rot=(0.18, 0.12, 0))
        add_cone((x + 0.48, y - 0.24, z + 0.44), 0.14, 0.02, 0.58, m_pink, rot=(0.15, 0.28, 0))
    elif kind == "bakery":
        add_box((x, y, z + 0.44), (1.04, 0.82, 0.74), m_cream, bevel=0.09)
        add_cone((x, y, z + 1.02), 0.84, 0.08, 0.52, m_purple)
        add_box((x, y - 0.43, z + 0.42), (0.34, 0.06, 0.34), m_glow, bevel=0.02)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.24, minor_radius=0.09, location=(x, y - 0.12, z + 1.32), rotation=(math.pi / 2, 0, 0))
        croiss = bpy.context.active_object
        set_mat(croiss, m_yellow)
        smooth_obj(croiss, 1)
    elif kind == "snow_express":
        add_cyl((x - 0.14, y, z + 0.38), 0.28, 0.82, m_white, rot=(0, math.pi / 2, 0))
        add_box((x + 0.36, y, z + 0.50), (0.48, 0.56, 0.58), m_red, bevel=0.06)
        add_cyl((x - 0.38, y, z + 0.68), 0.10, 0.34, m_gold)
        add_sphere((x - 0.56, y, z + 0.42), (0.10, 0.10, 0.10), m_glow)
        for wx in [-0.34, 0.05, 0.38]:
            add_cyl((x + wx, y - 0.30, z + 0.18), 0.14, 0.08, m_gold, rot=(math.pi / 2, 0, 0))
    elif kind == "pumpkin_patch":
        # Giant ribbed clay pumpkin!
        for k in range(6):
            ang = k * (math.pi / 3)
            add_sphere((x + math.cos(ang) * 0.22, y + math.sin(ang) * 0.22, z + 0.46), (0.36, 0.36, 0.42), m_orange)
        add_cyl((x, y, z + 0.92), 0.08, 0.28, m_green, rot=(0.2, 0.15, 0))
        add_sphere((x + 0.58, y - 0.25, z + 0.22), (0.20, 0.20, 0.18), m_orange)
    elif kind == "coral_post":
        # Coral lagoon boat + red mailbox
        add_box((x, y + 0.28, z + 0.12), (0.92, 0.44, 0.14), m_wood, bevel=0.03)
        add_box((x, y - 0.32, 0.14), (1.12, 0.50, 0.30), m_teal, bevel=0.08)
        add_box((x, y - 0.32, 0.40), (0.50, 0.38, 0.30), m_yellow, bevel=0.05)
        add_sphere((x - 0.62, y - 0.15, 0.20), (0.22, 0.22, 0.26), m_pink)
        add_box((x + 0.45, y + 0.28, z + 0.46), (0.22, 0.18, 0.28), m_red, bevel=0.04)
    elif kind == "plane_hill":
        # Giant folded clay paper plane ready on hilltop launchpad!
        add_cone((x, y, z + 0.58), 0.48, 0.02, 1.25, m_white, rot=(math.pi / 2 - 0.25, 0, -0.55), verts=3)
        add_cyl((x - 0.52, y + 0.22, z + 0.45), 0.05, 0.78, m_wood)
        add_box((x - 0.32, y + 0.22, z + 0.72), (0.38, 0.05, 0.24), m_coral, bevel=0.02)
        add_cyl((x + 0.52, y + 0.22, z + 0.45), 0.05, 0.78, m_wood)
        add_box((x + 0.72, y + 0.22, z + 0.72), (0.38, 0.05, 0.24), m_blue, bevel=0.02)
    elif kind == "shadow_theater":
        # Glowing golden shadow-puppet stage pavilion
        add_box((x, y, z + 0.16), (1.16, 0.76, 0.24), m_wood, bevel=0.05)
        add_box((x, y + 0.05, z + 0.64), (0.84, 0.16, 0.74), m_glow, bevel=0.03)
        add_box((x - 0.46, y - 0.06, z + 0.64), (0.22, 0.28, 0.80), m_red, bevel=0.04)
        add_box((x + 0.46, y - 0.06, z + 0.64), (0.22, 0.28, 0.80), m_red, bevel=0.04)
        add_box((x, y, z + 1.12), (1.20, 0.44, 0.22), m_red, bevel=0.05)
        add_sphere((x, y - 0.10, z + 1.32), (0.14, 0.14, 0.14), m_gold)

    return Vector((x, y, z + 0.75))


def scatter_scenery():
    trees = [
        (-9.2, 0.4, 0.9, False, False), (-7.8, 4.2, 0.85, False, False),
        (-5.2, 1.0, 0.9, False, False), (-4.4, -3.5, 0.85, False, True),
        (-0.8, 1.6, 0.8, True, False), (0.4, 4.7, 0.95, True, False),
        (3.4, 4.4, 0.9, True, False), (4.4, 0.6, 0.85, False, False),
        (0.4, -3.8, 0.85, False, True), (4.4, -1.6, 0.78, False, True),
        (8.0, 3.4, 0.85, False, False), (8.2, -2.5, 0.8, False, False),
    ]
    for sx, sy, sc, snowy, autumn in trees:
        add_clay_tree(sx, sy, sc, snowy=snowy, autumn=autumn)

    cloud_mat = make_clay_mat("CloudWhite", "#fffbf2", roughness=0.72, bump_strength=0.04)
    for cx, cy, cz in [(-10.2, 5.8, 3.1), (0.0, 6.4, 3.3), (10.4, 5.6, 3.0)]:
        add_sphere((cx, cy, cz), (0.92, 0.52, 0.42), cloud_mat)
        add_sphere((cx - 0.62, cy, cz - 0.06), (0.60, 0.40, 0.34), cloud_mat)
        add_sphere((cx + 0.64, cy, cz - 0.05), (0.62, 0.42, 0.36), cloud_mat)


def setup_camera_and_lights():
    cam_data = bpy.data.cameras.new("S3MapCam")
    cam_data.type = "PERSP"
    cam_data.lens = 42.0
    cam = bpy.data.objects.new("S3MapCam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector((0.0, -20.8, 18.6))
    direction = Vector((0.0, 0.2, 0.4)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    def add_area(name, loc, target, energy, size, hex_col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = hex_to_rgba(hex_col)[:3]
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()
        return lo

    sun_d = bpy.data.lights.new("KeySun", type="SUN")
    sun_d.energy = 2.85
    sun_d.angle = 0.24
    sun_d.color = hex_to_rgba("#fff0d4")[:3]
    key = bpy.data.objects.new("KeySun", sun_d)
    bpy.context.scene.collection.objects.link(key)
    key.location = Vector((-12.0, -10.0, 18.0))
    key.rotation_euler = (Vector((0, 0, 0)) - key.location).to_track_quat("-Z", "Y").to_euler()

    fill = add_area("SkyFill", (16.0, -10.0, 14.0), (0, 0, 0), 2200, 18.0, "#a8e6e8")
    rim = add_area("WarmRim", (2.0, 18.0, 14.0), (0, 0, 0), 1800, 16.0, "#ffd8a4")

    world = bpy.data.worlds.new("S3IslandWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#9ddbe0")
        bg.inputs["Strength"].default_value = 0.26

    return cam, key, fill, rim, world


def configure_render(res_x=1280, res_y=800, samples=22):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.032
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
    scene.view_settings.exposure = -0.18


def render_to_webp(png_path, webp_path, quality=86):
    bpy.context.scene.render.filepath = png_path
    bpy.ops.render.render(write_still=True)
    subprocess.run(
        [
            "/opt/pyenv/shims/python3",
            "-c",
            "import sys; from PIL import Image; "
            "Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], 'WEBP', quality=int(sys.argv[3]))",
            png_path,
            webp_path,
            str(quality),
        ],
        check=True,
    )
    os.remove(png_path)
    print(f"Wrote {webp_path} ({os.path.getsize(webp_path)} bytes)")


def main():
    clear_scene()
    build_island_terrain()
    anchors = {}
    for lm in LANDMARKS_S3:
        anchors[lm["id"]] = build_landmark(lm)
    scatter_scenery()
    cam, key, fill, rim, world = setup_camera_and_lights()
    configure_render(1280, 800, samples=22)
    bpy.context.view_layer.update()

    scene = bpy.context.scene
    exported = []
    for lm in LANDMARKS_S3:
        co_2d = world_to_camera_view(scene, cam, anchors[lm["id"]])
        exported.append({
            "index": lm["index"],
            "id": lm["id"],
            "season": lm["season"],
            "zone": lm["zone"],
            "x": round(co_2d.x * 100.0, 2),
            "y": round((1.0 - co_2d.y) * 100.0, 2),
        })

    json_path = os.path.join(OUT_DIR, "landmarks-s3.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(exported, f, indent=2, ensure_ascii=False)
    print(f"Wrote {json_path} ({len(exported)} landmarks)")

    render_to_webp(
        os.path.join(OUT_DIR, "_map_s3_day.png"),
        os.path.join(OUT_DIR, "map-s3-day.webp"),
        quality=86,
    )

    # Twilight / starry lantern pass where lighthouse, crystal cave, bakery, express & shadow theater glow!
    key.location = Vector((-16.0, -7.0, 7.2))
    key.rotation_euler = (Vector((0, 0, 0)) - key.location).to_track_quat("-Z", "Y").to_euler()
    key.data.energy = 2.4
    key.data.color = hex_to_rgba("#ffa660")[:3]
    fill.data.energy = 1500
    fill.data.color = hex_to_rgba("#6c8fd0")[:3]
    rim.data.energy = 2600
    rim.data.color = hex_to_rgba("#ff8d64")[:3]
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#526ea6")
        bg.inputs["Strength"].default_value = 0.20
    scene.view_settings.exposure = -0.05

    render_to_webp(
        os.path.join(OUT_DIR, "_map_s3_sunset.png"),
        os.path.join(OUT_DIR, "map-s3-sunset.webp"),
        quality=85,
    )


if __name__ == "__main__":
    main()
