"""
Blender 4.0 headless script: Render Star Word Island 2.5D soft-clay diorama map.

Outputs:
  - app/public/images/island/map-day.webp   (1600x1000 sunlit soft-clay island)
  - app/public/images/island/map-mist.webp  (1600x1000 dreamy morning-mist pass)
  - app/public/images/island/landmarks.json (exact projected 2D anchor coords x%, y% for all 20 stories)

Run:
  blender --background --python app/scripts/blender/render_island_map.py
"""
import json
import math
import os
import random
import subprocess
import bpy
from mathutils import Vector, Euler
from bpy_extras.object_utils import world_to_camera_view

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "app", "public", "images", "island")
os.makedirs(OUT_DIR, exist_ok=True)

random.seed(42)

# All 20 stories laid out along a scenic S-curve across Star Word Island (West -> Center -> East -> Rainbow Bay)
# World coordinates: X in [-11.5, 11.5], Y in [-6.5, 6.5]
LANDMARKS = [
    # Season 1 (West & South-West hills, forest, desert, kitchen)
    {"id": "flag-in-the-fog",        "season": 1, "kind": "flag_hill",    "pos": (-9.4,  3.8), "zone": "Fog Hill"},
    {"id": "spot-the-cub",           "season": 1, "kind": "jungle_rock",  "pos": (-8.8,  0.7), "zone": "Cub Grove"},
    {"id": "a-lot-of-dots",          "season": 1, "kind": "art_booth",    "pos": (-7.4, -2.5), "zone": "Dot Plaza"},
    {"id": "the-big-tug",            "season": 1, "kind": "desert_tent",  "pos": (-5.0, -4.4), "zone": "Sunny Dune"},
    {"id": "one-hundred-steps",      "season": 1, "kind": "steps_hut",    "pos": (-5.6,  2.7), "zone": "Nan's Hill"},
    {"id": "mia-can-cook",           "season": 1, "kind": "jam_kitchen",  "pos": (-4.5, -0.3), "zone": "Jam Kitchen"},
    # Season 2 (Central pond -> harbor -> lake -> meadow -> hills -> coast -> finale bay)
    {"id": "camp-by-the-pond",       "season": 2, "kind": "pond_camp",    "pos": (-2.4,  4.0), "zone": "Frog Pond"},
    {"id": "shop-by-the-ship",       "season": 2, "kind": "harbor_ship",  "pos": (-1.5, -4.6), "zone": "Ship Dock"},
    {"id": "band-on-the-bench",      "season": 2, "kind": "park_bench",   "pos": (-1.5,  0.6), "zone": "Bench Park"},
    {"id": "cake-by-the-lake",       "season": 2, "kind": "lake_cake",    "pos": ( 0.4,  3.4), "zone": "Cake Lake"},
    {"id": "tune-at-home",           "season": 2, "kind": "music_home",   "pos": ( 0.8, -1.7), "zone": "Music Home"},
    {"id": "prince-on-stage",        "season": 2, "kind": "stage_arch",   "pos": ( 2.5,  0.9), "zone": "Star Stage"},
    {"id": "sunset-picnic",          "season": 2, "kind": "windmill",     "pos": ( 3.4,  4.3), "zone": "Windmill Hill"},
    {"id": "sunny-bridge-fair",      "season": 2, "kind": "bridge_fair",  "pos": ( 3.8, -3.2), "zone": "Bridge Fair"},
    {"id": "stars-at-the-farm",      "season": 2, "kind": "red_barn",     "pos": ( 5.7,  2.8), "zone": "Star Farm"},
    {"id": "rain-train-to-the-beach","season": 2, "kind": "train_station","pos": ( 6.3, -0.6), "zone": "Rain Train"},
    {"id": "moonlight-pie-camp",     "season": 2, "kind": "moon_camp",    "pos": ( 7.9,  4.1), "zone": "Moon Camp"},
    {"id": "crown-at-the-fair",      "season": 2, "kind": "harvest_house","pos": ( 7.6, -3.5), "zone": "Crown Fair"},
    {"id": "castle-on-the-cliff",    "season": 2, "kind": "cliff_castle", "pos": ( 9.8,  2.1), "zone": "Cliff Castle"},
    {"id": "star-island-parade",     "season": 2, "kind": "rainbow_bay",  "pos": ( 9.6, -1.3), "zone": "Parade Bay"},
]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    # sRGB to linear
    def to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (to_lin(r), to_lin(g), to_lin(b), alpha)


MAT_CACHE = {}


def make_clay_mat(name, hex_color, roughness=0.62, metallic=0.0, emission=0.0, emission_hex=None, bump_strength=0.07):
    if name in MAT_CACHE:
        return MAT_CACHE[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Warm AO crevice shading for outlined clay warmth
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.65
    ao.inputs["Color"].default_value = hex_to_rgba(hex_color)

    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.32
    mix_ao.inputs["A"].default_value = hex_to_rgba(hex_color)
    # Darken crevices toward cozy warm brown
    nt.links.new(ao.outputs["AO"], mix_ao.inputs["B"])
    nt.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.12 if metallic == 0.0 else 0.0
        bsdf.inputs["Subsurface Scale"].default_value = 0.08
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.08 if metallic == 0.0 else 0.25
        bsdf.inputs["Coat Roughness"].default_value = 0.35

    if emission > 0:
        e_col = hex_to_rgba(emission_hex or hex_color)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = e_col
            bsdf.inputs["Emission Strength"].default_value = emission

    if bump_strength > 0:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 22.0
        noise.inputs["Detail"].default_value = 4.0
        noise.inputs["Roughness"].default_value = 0.55
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.03
        nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    MAT_CACHE[name] = mat
    return mat


def make_water_mat():
    mat = bpy.data.materials.new(name="OceanWater")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Gentle turquoise-to-aqua radial gradient
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 3.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = hex_to_rgba("#2a98a8")
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = hex_to_rgba("#52c1c4")
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.28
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


def add_box(loc, scale, mat, rot=(0, 0, 0), bevel=0.14):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = scale
    set_mat(o, mat)
    if bevel > 0:
        b = o.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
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
    """Smooth continuous elevation function for the sculpted clay island."""
    # Main oval island footprint with organic bays
    nx = x / 11.4
    ny = y / 6.2
    angle = math.atan2(ny, nx)
    wobble = 0.08 * math.sin(angle * 3.0 + 0.6) + 0.05 * math.cos(angle * 5.0 - 0.4)
    r = math.sqrt(nx * nx + ny * ny) - wobble

    if r >= 1.06:
        return -0.35

    # Smooth beach-to-meadow shelf
    edge = max(0.0, min(1.0, (1.06 - r) / 0.24))
    base = -0.35 + 0.85 * (edge * edge * (3 - 2 * edge))

    # Gentle themed hills for specific regions
    def bump(cx, cy, rad, amp):
        d2 = (x - cx) ** 2 + (y - cy) ** 2
        return amp * math.exp(-d2 / (2.0 * rad * rad))

    h = base
    h += bump(-9.4, 3.8, 2.2, 0.95)   # Fog Hill (NW)
    h += bump(-5.6, 2.7, 1.8, 0.72)   # Nan's 100 Steps Hill
    h += bump( 3.4, 4.3, 2.0, 0.82)   # Windmill Hill (N)
    h += bump( 9.8, 2.1, 1.7, 1.05)   # Coastal Cliff Castle (NE)
    h += bump( 7.9, 4.1, 1.6, 0.45)   # Moon Camp bluff
    h -= bump(-2.4, 4.0, 1.2, 0.22)   # Frog Pond basin
    h -= bump( 0.4, 3.4, 1.3, 0.24)   # Cake Lake basin
    return h


def build_island_terrain():
    # Ocean plane
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=40, y_subdivisions=28, size=56.0, location=(0, 0, -0.05))
    ocean = bpy.context.active_object
    ocean.name = "Ocean"
    set_mat(ocean, make_water_mat())
    smooth_obj(ocean, 0)

    # Foam rim rings around island shoreline
    foam_mat = make_clay_mat("Foam", "#f5fbfa", roughness=0.55, bump_strength=0.03)
    for k in range(36):
        ang = (k / 36.0) * math.tau
        wob = 0.08 * math.sin(ang * 3.0 + 0.6) + 0.05 * math.cos(ang * 5.0 - 0.4)
        rr = 1.01 + wob
        fx = math.cos(ang) * 11.4 * rr
        fy = math.sin(ang) * 6.2 * rr
        add_sphere((fx, fy, -0.04), (0.85, 0.52, 0.09), foam_mat, subsurf=0)

    # Sculpted island mesh with vertex-color-like multi-zone blending via shader
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=96, y_subdivisions=64, size=26.0, location=(0, 0, 0))
    isle = bpy.context.active_object
    isle.name = "StarWordIsland"
    isle.scale = (1.0, 0.62, 1.0)
    bpy.ops.object.transform_apply(scale=True)

    mesh = isle.data
    vcol = mesh.color_attributes.new(name="TerrainCol", type="FLOAT_COLOR", domain="POINT")

    c_sand = hex_to_rgba("#e2c288")
    c_grass = hex_to_rgba("#6ab468")
    c_meadow = hex_to_rgba("#86c46e")
    c_desert = hex_to_rgba("#e6ae5f")
    c_cliff = hex_to_rgba("#b5a080")
    c_pine = hex_to_rgba("#509659")

    for i, v in enumerate(mesh.vertices):
        x, y = v.co.x, v.co.y
        z = island_height(x, y)
        v.co.z = z

        # Zone coloring
        col = list(c_grass)
        if z < 0.22:
            col = list(c_sand)
        elif -7.2 < x < -2.8 and -5.6 < y < -2.4:
            # Sunny desert dune (Story 4)
            col = list(c_desert)
        elif x > 8.4 and y > 0.6 and z > 0.72:
            # Rocky coastal cliff top (Story 19)
            col = list(c_cliff if z < 1.15 else c_meadow)
        elif x < -7.4 and y > 1.8:
            # Fog Hill cool mossy green
            col = list(c_pine)
        elif z > 0.85:
            col = list(c_meadow)
        vcol.data[i].color = tuple(col)

    # Build terrain shader reading TerrainCol + warm clay bump & AO
    mat = bpy.data.materials.new("IslandTerrainMat")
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

    bsdf.inputs["Roughness"].default_value = 0.68
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.08
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 18.0
    noise.inputs["Detail"].default_value = 4.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.06
    bump.inputs["Distance"].default_value = 0.04
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    set_mat(isle, mat)
    smooth_obj(isle, 1)

    # Inland Frog Pond (S7) & Cake Lake (S10) water ovals
    pond_mat = make_clay_mat("PondBlue", "#58c4d8", roughness=0.22, bump_strength=0.02)
    add_cyl((-2.4, 4.0, island_height(-2.4, 4.0) + 0.04), 0.95, 0.08, pond_mat, bevel=0.02)
    add_cyl((0.4, 3.4, island_height(0.4, 3.4) + 0.04), 1.15, 0.08, pond_mat, bevel=0.02)

    # Winding clay stepping-stone path connecting all 20 landmarks in order
    stone_mat = make_clay_mat("PathStone", "#f5ebd6", roughness=0.65, bump_strength=0.05)
    for idx in range(len(LANDMARKS) - 1):
        x1, y1 = LANDMARKS[idx]["pos"]
        x2, y2 = LANDMARKS[idx + 1]["pos"]
        dist = math.hypot(x2 - x1, y2 - y1)
        steps = max(4, int(dist * 2.2))
        for s in range(1, steps):
            t = s / steps
            px = x1 + (x2 - x1) * t + math.sin(t * math.pi) * 0.16 * (-1 if idx % 2 else 1)
            py = y1 + (y2 - y1) * t
            pz = island_height(px, py)
            if pz > 0.05:
                add_cyl((px, py, pz + 0.03), 0.16, 0.06, stone_mat, bevel=0.02, verts=12)


def add_clay_tree(x, y, scale=1.0, pine=False):
    z = island_height(x, y)
    if z < 0.22:
        return
    trunk_m = make_clay_mat("WoodBrown", "#8a5a3c")
    if pine:
        leaf_m = make_clay_mat("PineGreen", "#4d915c")
        add_cyl((x, y, z + 0.22 * scale), 0.10 * scale, 0.44 * scale, trunk_m)
        add_cone((x, y, z + 0.62 * scale), 0.42 * scale, 0.05 * scale, 0.68 * scale, leaf_m)
        add_cone((x, y, z + 0.98 * scale), 0.32 * scale, 0.03 * scale, 0.55 * scale, leaf_m)
    else:
        leaf_m = make_clay_mat("LeafGreen", "#68b667")
        add_cyl((x, y, z + 0.25 * scale), 0.11 * scale, 0.50 * scale, trunk_m)
        add_sphere((x, y, z + 0.68 * scale), (0.38 * scale, 0.36 * scale, 0.34 * scale), leaf_m)
        add_sphere((x + 0.18 * scale, y - 0.1 * scale, z + 0.58 * scale), (0.24 * scale, 0.24 * scale, 0.22 * scale), leaf_m)


def build_landmark(lm):
    x, y = lm["pos"]
    z = max(0.08, island_height(x, y))
    kind = lm["kind"]

    # Shared palette
    m_cream = make_clay_mat("ClayCream", "#fdf3de")
    m_yellow = make_clay_mat("ClayYellow", "#f6cb5a")
    m_coral = make_clay_mat("ClayCoral", "#e76f57")
    m_red = make_clay_mat("ClayRed", "#d94f48")
    m_teal = make_clay_mat("ClayTeal", "#4db2ac")
    m_blue = make_clay_mat("ClayBlue", "#5c9ce6")
    m_purple = make_clay_mat("ClayPurple", "#9875cf")
    m_wood = make_clay_mat("ClayWood", "#9d6844")
    m_stone = make_clay_mat("ClayStone", "#d9d0c0")
    m_gold = make_clay_mat("ClayGold", "#f4c142", roughness=0.32, metallic=0.35)
    m_glow = make_clay_mat("ClayGlow", "#ffe48a", roughness=0.3, emission=1.8, emission_hex="#ffd466")
    m_pink = make_clay_mat("ClayPink", "#f08ca8")
    m_white = make_clay_mat("ClayWhite", "#ffffff")

    # Small flat clay plaza pad under each landmark
    add_cyl((x, y, z + 0.03), 0.72, 0.08, make_clay_mat("PadSand", "#f2e4c4"), bevel=0.03)

    if kind == "flag_hill":
        add_cyl((x, y, z + 0.7), 0.07, 1.35, m_wood)
        add_box((x + 0.42, y, z + 1.12), (0.78, 0.08, 0.44), m_coral, bevel=0.03)
        add_sphere((x, y, z + 1.42), (0.12, 0.12, 0.12), m_gold)
    elif kind == "jungle_rock":
        add_sphere((x - 0.15, y + 0.1, z + 0.38), (0.58, 0.48, 0.42), m_stone)
        add_sphere((x + 0.32, y - 0.15, z + 0.28), (0.36, 0.34, 0.30), m_gold)
        add_clay_tree(x - 0.55, y + 0.45, 0.85, pine=False)
    elif kind == "art_booth":
        add_box((x, y, z + 0.42), (0.95, 0.65, 0.65), m_cream, bevel=0.08)
        add_box((x, y, z + 0.88), (1.12, 0.82, 0.22), m_coral, bevel=0.06)
        for dx, col in [(-0.28, m_yellow), (0.0, m_blue), (0.28, m_pink)]:
            add_sphere((x + dx, y - 0.36, z + 0.52), (0.12, 0.10, 0.12), col)
    elif kind == "desert_tent":
        add_cone((x, y, z + 0.55), 0.75, 0.06, 0.98, m_yellow)
        add_cyl((x + 0.65, y - 0.2, z + 0.36), 0.10, 0.65, make_clay_mat("Cactus", "#5ea864"))
        add_sphere((x + 0.65, y - 0.2, z + 0.70), (0.11, 0.11, 0.12), make_clay_mat("Cactus", "#5ea864"))
    elif kind == "steps_hut":
        for s in range(4):
            add_box((x, y - 0.55 + s * 0.18, z + 0.08 + s * 0.12), (0.68, 0.22, 0.12), m_stone, bevel=0.03)
        add_box((x, y + 0.22, z + 0.62), (0.85, 0.72, 0.65), m_yellow, bevel=0.08)
        add_cone((x, y + 0.22, z + 1.15), 0.72, 0.06, 0.55, m_red)
    elif kind == "jam_kitchen":
        add_box((x, y, z + 0.42), (0.96, 0.78, 0.72), m_cream, bevel=0.09)
        add_cone((x, y, z + 0.98), 0.78, 0.08, 0.52, m_teal)
        add_cyl((x + 0.34, y - 0.28, z + 0.30), 0.18, 0.36, m_coral)  # jam jar
        add_cyl((x + 0.34, y - 0.28, z + 0.50), 0.20, 0.08, m_white)
    elif kind == "pond_camp":
        add_cone((x - 0.45, y - 0.35, z + 0.46), 0.62, 0.06, 0.78, m_cream)
        add_cyl((x + 0.45, y - 0.2, z + 0.34), 0.16, 0.34, m_glow)  # camp lantern
        add_cyl((x + 0.45, y - 0.2, z + 0.54), 0.20, 0.08, m_wood)
    elif kind == "harbor_ship":
        # Wooden dock + clay sailboat sitting on turquoise water edge
        add_box((x, y + 0.35, z + 0.15), (0.95, 0.45, 0.14), m_wood, bevel=0.03)
        add_box((x, y - 0.35, 0.16), (1.15, 0.52, 0.34), m_wood, bevel=0.10)
        add_cyl((x, y - 0.35, 0.75), 0.05, 1.05, m_wood)
        add_box((x + 0.22, y - 0.35, 0.85), (0.58, 0.06, 0.62), m_white, bevel=0.02)
        add_box((x - 0.15, y - 0.35, 1.24), (0.28, 0.04, 0.14), m_coral, bevel=0.01)
    elif kind == "park_bench":
        add_box((x, y, z + 0.26), (1.05, 0.38, 0.12), m_wood, bevel=0.03)
        add_box((x, y + 0.16, z + 0.48), (1.05, 0.10, 0.34), m_wood, bevel=0.03)
        add_cyl((x + 0.48, y - 0.28, z + 0.22), 0.22, 0.28, m_red)  # band drum
        add_cyl((x + 0.48, y - 0.28, z + 0.37), 0.23, 0.05, m_cream)
    elif kind == "lake_cake":
        # Tiered birthday cake pavilion beside lake
        add_cyl((x + 0.15, y - 0.35, z + 0.26), 0.48, 0.36, m_pink)
        add_cyl((x + 0.15, y - 0.35, z + 0.54), 0.34, 0.28, m_cream)
        add_cyl((x + 0.15, y - 0.35, z + 0.78), 0.05, 0.24, m_yellow)
        add_sphere((x + 0.15, y - 0.35, z + 0.94), (0.07, 0.07, 0.11), m_glow)
    elif kind == "music_home":
        add_box((x, y, z + 0.44), (0.98, 0.80, 0.74), m_blue, bevel=0.09)
        add_cone((x, y, z + 1.02), 0.80, 0.08, 0.56, m_coral)
        add_sphere((x + 0.48, y - 0.2, z + 1.15), (0.14, 0.14, 0.14), m_gold)
        add_cyl((x + 0.58, y - 0.2, z + 1.38), 0.04, 0.44, m_gold)
    elif kind == "stage_arch":
        add_cyl((x, y, z + 0.16), 0.72, 0.24, m_wood)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.66, minor_radius=0.11, location=(x, y + 0.12, z + 0.55), rotation=(math.pi / 2, 0, 0))
        arch = bpy.context.active_object
        set_mat(arch, m_purple)
        smooth_obj(arch, 1)
        add_sphere((x, y + 0.12, z + 1.24), (0.16, 0.16, 0.16), m_gold)
    elif kind == "windmill":
        add_cone((x, y, z + 0.68), 0.48, 0.26, 1.25, m_cream)
        add_cone((x, y, z + 1.42), 0.34, 0.05, 0.36, m_coral)
        # 4 windmill blades facing camera-front (-Y)
        for ang in [0.4, 0.4 + math.pi / 2, 0.4 + math.pi, 0.4 + 1.5 * math.pi]:
            bx = x + math.cos(ang) * 0.42
            bz = z + 1.12 + math.sin(ang) * 0.42
            add_box((bx, y - 0.34, bz), (0.72, 0.06, 0.16), m_wood, rot=(0, -ang, 0), bevel=0.02)
        add_sphere((x, y - 0.36, z + 1.12), (0.12, 0.12, 0.12), m_gold)
    elif kind == "bridge_fair":
        add_box((x, y, z + 0.28), (1.18, 0.48, 0.16), m_wood, bevel=0.05)
        for dx in [-0.45, 0.45]:
            add_cyl((x + dx, y - 0.22, z + 0.48), 0.06, 0.42, m_coral)
            add_cyl((x + dx, y + 0.22, z + 0.48), 0.06, 0.42, m_coral)
        add_sphere((x, y, z + 0.62), (0.16, 0.16, 0.16), m_yellow)
    elif kind == "red_barn":
        add_box((x, y, z + 0.46), (1.05, 0.82, 0.78), m_red, bevel=0.08)
        add_cone((x, y, z + 1.06), 0.84, 0.08, 0.54, m_wood)
        add_sphere((x, y - 0.44, z + 0.72), (0.14, 0.06, 0.14), m_gold)
    elif kind == "train_station":
        # Cute clay steam train engine
        add_cyl((x - 0.12, y, z + 0.38), 0.28, 0.75, m_teal, rot=(0, math.pi / 2, 0))
        add_box((x + 0.34, y, z + 0.48), (0.46, 0.54, 0.56), m_coral, bevel=0.06)
        add_cyl((x - 0.34, y, z + 0.68), 0.10, 0.34, m_yellow)
        for wx in [-0.32, 0.05, 0.38]:
            add_cyl((x + wx, y - 0.28, z + 0.18), 0.14, 0.08, m_gold, rot=(math.pi / 2, 0, 0))
    elif kind == "moon_camp":
        add_cone((x - 0.25, y, z + 0.48), 0.62, 0.06, 0.82, m_cream)
        add_cyl((x + 0.42, y - 0.18, z + 0.58), 0.05, 1.05, m_wood)
        add_sphere((x + 0.42, y - 0.18, z + 0.96), (0.18, 0.18, 0.22), m_glow)
    elif kind == "harvest_house":
        add_box((x, y, z + 0.42), (0.94, 0.78, 0.72), m_yellow, bevel=0.09)
        add_cone((x, y, z + 0.98), 0.78, 0.08, 0.52, m_red)
        # Tiny harvest crown on top
        bpy.ops.mesh.primitive_torus_add(major_radius=0.22, minor_radius=0.07, location=(x, y, z + 1.24))
        cr = bpy.context.active_object
        set_mat(cr, m_gold)
        smooth_obj(cr, 1)
    elif kind == "cliff_castle":
        # Iconic 3-turret cream stone castle on NE cliff
        add_box((x, y, z + 0.46), (0.98, 0.82, 0.78), m_stone, bevel=0.07)
        for tx, ty, th in [(-0.44, -0.34, 1.08), (0.44, -0.34, 1.08), (0.0, 0.28, 1.38)]:
            add_cyl((x + tx, y + ty, z + th * 0.5), 0.22, th, m_stone)
            add_cone((x + tx, y + ty, z + th + 0.24), 0.28, 0.03, 0.46, m_coral)
        add_box((x, y - 0.42, z + 0.32), (0.32, 0.08, 0.44), m_wood, bevel=0.03)
    elif kind == "rainbow_bay":
        # Grand Finale Rainbow Arch over Parade Float!
        rainbow_cols = ["#e75b55", "#f39c4b", "#f6d254", "#66bc73", "#58a4e6", "#9d76d4"]
        for i, hx in enumerate(rainbow_cols):
            rad = 0.98 - i * 0.095
            bpy.ops.mesh.primitive_torus_add(
                major_radius=rad, minor_radius=0.055,
                location=(x, y + 0.08, z + 0.30),
                rotation=(math.pi / 2, 0, -0.25),
            )
            rb = bpy.context.active_object
            set_mat(rb, make_clay_mat(f"Rainbow_{i}", hx, roughness=0.45, emission=0.2))
            smooth_obj(rb, 1)
        add_box((x, y - 0.12, z + 0.26), (0.85, 0.46, 0.26), m_gold, bevel=0.06)
        add_sphere((x - 0.78, y + 0.08, z + 0.28), (0.28, 0.24, 0.22), m_white)
        add_sphere((x + 0.78, y + 0.08, z + 0.28), (0.28, 0.24, 0.22), m_white)

    # Return 3D anchor slightly above landmark center for exact UI pin projection
    return Vector((x, y, z + 0.55))


def scatter_scenery():
    # Decorative clay trees around empty patches (avoiding landmarks)
    spots = [
        (-10.4, 2.0, 0.85, True), (-10.1, -1.2, 0.8, False), (-8.4, 4.9, 0.8, True),
        (-7.0, 4.6, 0.9, True), (-6.8, -0.5, 0.75, False), (-3.8, 1.8, 0.8, False),
        (-3.6, -2.6, 0.75, False), (-0.4, 4.8, 0.85, True), (-0.2, 1.8, 0.7, False),
        (1.6, 4.9, 0.85, True), (1.9, -3.7, 0.8, False), (4.6, 1.2, 0.75, False),
        (5.2, -2.0, 0.75, False), (6.8, 1.4, 0.85, True), (8.9, 3.6, 0.8, True),
        (9.1, -4.1, 0.75, False), (-3.4, 4.9, 0.75, True), (4.8, 4.7, 0.8, True),
    ]
    for sx, sy, sc, is_pine in spots:
        add_clay_tree(sx, sy, sc, pine=is_pine)

    # Cute fluffy clay clouds floating in the top corners
    cloud_mat = make_clay_mat("CloudWhite", "#fffbf2", roughness=0.72, bump_strength=0.04)
    cloud_groups = [(-11.2, 6.2, 3.2), (0.8, 6.8, 3.4), (11.5, 5.8, 3.1)]
    for cx, cy, cz in cloud_groups:
        add_sphere((cx, cy, cz), (0.95, 0.55, 0.45), cloud_mat)
        add_sphere((cx - 0.65, cy, cz - 0.08), (0.62, 0.42, 0.36), cloud_mat)
        add_sphere((cx + 0.68, cy, cz - 0.06), (0.65, 0.44, 0.38), cloud_mat)

    # Tiny sailboats out in the turquoise sea
    m_wood = make_clay_mat("ClayWood", "#9d6844")
    m_white = make_clay_mat("ClayWhite", "#ffffff")
    m_coral = make_clay_mat("ClayCoral", "#e76f57")
    for bx, by in [(-11.8, -4.2), (11.6, -4.8), (12.4, 0.8)]:
        add_box((bx, by, 0.08), (0.65, 0.28, 0.18), m_wood, bevel=0.05)
        add_box((bx + 0.05, by, 0.44), (0.36, 0.04, 0.42), m_white, bevel=0.01)
        add_sphere((bx, by, 0.70), (0.06, 0.06, 0.06), m_coral)


def setup_camera_and_lights():
    # Isometric-feeling 3/4 tilted storybook diorama camera
    cam_data = bpy.data.cameras.new("MapCam")
    cam_data.type = "PERSP"
    cam_data.lens = 42.0
    cam = bpy.data.objects.new("MapCam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector((0.0, -21.5, 19.2))
    direction = Vector((0.0, 0.2, 0.4)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    # Warm storybook studio three-point lighting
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

    # Sculpted SUN key light for soft, crisp polymer-clay shadows + gentle sky fill & warm rim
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

    world = bpy.data.worlds.new("IslandWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#9ddbe0")
        bg.inputs["Strength"].default_value = 0.26

    return cam, key, fill, rim, world


def configure_render(res_x=1280, res_y=800, samples=24):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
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
    for lm in LANDMARKS:
        anchors[lm["id"]] = build_landmark(lm)
    scatter_scenery()
    cam, key, fill, rim, world = setup_camera_and_lights()
    configure_render(1280, 800, samples=24)
    bpy.context.view_layer.update()

    # Export exact 2D projected coordinates for all 20 landmarks
    scene = bpy.context.scene
    exported = []
    for idx, lm in enumerate(LANDMARKS):
        co_2d = world_to_camera_view(scene, cam, anchors[lm["id"]])
        exported.append({
            "index": idx + 1,
            "id": lm["id"],
            "season": lm["season"],
            "zone": lm["zone"],
            "x": round(co_2d.x * 100.0, 2),
            "y": round((1.0 - co_2d.y) * 100.0, 2),
        })

    json_path = os.path.join(OUT_DIR, "landmarks.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(exported, f, indent=2, ensure_ascii=False)
    print(f"Wrote {json_path} ({len(exported)} landmarks)")

    # 1. Sunlit day map
    render_to_webp(
        os.path.join(OUT_DIR, "_map_day.png"),
        os.path.join(OUT_DIR, "map-day.webp"),
        quality=86,
    )

    # 2. Dreamy golden-sunset alternate map pass for ambient toggle
    key.location = Vector((-16.0, -7.0, 7.2))
    key.rotation_euler = (Vector((0, 0, 0)) - key.location).to_track_quat("-Z", "Y").to_euler()
    key.data.energy = 2.6
    key.data.color = hex_to_rgba("#ffaa62")[:3]
    fill.data.energy = 1600
    fill.data.color = hex_to_rgba("#7697d1")[:3]
    rim.data.energy = 2600
    rim.data.color = hex_to_rgba("#ff8e62")[:3]
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_rgba("#627fb5")
        bg.inputs["Strength"].default_value = 0.22
    scene.view_settings.exposure = -0.05

    render_to_webp(
        os.path.join(OUT_DIR, "_map_sunset.png"),
        os.path.join(OUT_DIR, "map-sunset.webp"),
        quality=85,
    )


if __name__ == "__main__":
    main()
