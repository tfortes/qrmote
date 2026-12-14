"""
Builds reusable Blender scenes (.blend) and renders photorealistic studio product
shots of QRmote's real controller layouts & modes onto 3D smartphones.

Usage:
  blender --background --python render-assets/build-and-render.py -- --all
  blender --background --python render-assets/build-and-render.py -- --scene hero
  blender --background --python render-assets/build-and-render.py -- --scene showcase
  blender --background --python render-assets/build-and-render.py -- --all --samples 56

Outputs:
  render-assets/qrmote-hero.blend      -> public/assets/hero-stage.jpg (1920x1080)
  render-assets/qrmote-showcase.blend  -> public/assets/layouts/{ps,xbox,switch,retro,mini,trackball,gyro}.jpg (1600x900)
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
SCREENS_DIR = os.path.join(SCRIPT_DIR, "screens")
ASSETS_DIR = os.path.join(ROOT_DIR, "public", "assets")
LAYOUTS_OUT_DIR = os.path.join(ASSETS_DIR, "layouts")

os.makedirs(ASSETS_DIR, exist_ok=True)
os.makedirs(LAYOUTS_OUT_DIR, exist_ok=True)


SHOWCASE_SLIDES = [
    ("ps", "ps.png", (0.0, 0.88, 1.0)),
    ("xbox", "xbox.png", (0.13, 0.78, 0.37)),
    ("switch", "switch.png", (1.0, 0.24, 0.16)),
    ("retro", "retro.png", (0.65, 0.54, 0.98)),
    ("mini", "mini.png", (0.22, 0.74, 0.97)),
    ("trackball", "trackball.png", (0.0, 0.88, 1.0)),
    ("gyro", "gyro.png", (0.22, 0.74, 0.97)),
    ("wheel", "wheel.png", (0.0, 0.88, 1.0)),
    ("trackpad", "trackpad.png", (0.0, 0.88, 1.0)),
    ("custom", "custom.png", (0.96, 0.62, 0.04)),
]


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    scene_mode = "all"
    samples = 56
    res_scale = 100
    only_slide = None
    i = 0
    while i < len(argv):
        if argv[i] == "--scene" and i + 1 < len(argv):
            scene_mode = argv[i + 1]
            i += 2
        elif argv[i] == "--all":
            scene_mode = "all"
            i += 1
        elif argv[i] == "--samples" and i + 1 < len(argv):
            samples = int(argv[i + 1])
            i += 2
        elif argv[i] == "--scale" and i + 1 < len(argv):
            res_scale = int(argv[i + 1])
            i += 2
        elif argv[i] == "--only" and i + 1 < len(argv):
            only_slide = argv[i + 1]
            i += 2
        else:
            i += 1
    return scene_mode, samples, res_scale, only_slide


def reset_scene(res_x=1920, res_y=1080):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    # CPU + OpenImageDenoise for rock-solid compatibility across Blender 2.92+ & all GPUs
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 2

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 94

    scene.view_settings.view_transform = "Filmic"
    scene.view_settings.look = "Medium High Contrast"
    scene.view_settings.exposure = 0.0

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.008, 0.011, 0.017, 1.0)
        bg.inputs[1].default_value = 0.45

    return scene


def rounded_rect_points(width, height, radius, segs_per_corner=16):
    hw = width * 0.5
    hh = height * 0.5
    r = min(radius, hw * 0.9, hh * 0.9)
    corners = [
        (hw - r, hh - r, 0.0, math.pi * 0.5),
        (-hw + r, hh - r, math.pi * 0.5, math.pi),
        (-hw + r, -hh + r, math.pi, math.pi * 1.5),
        (hw - r, -hh + r, math.pi * 1.5, math.pi * 2.0),
    ]
    pts = []
    for cx, cy, a0, a1 in corners:
        for k in range(segs_per_corner + 1):
            a = a0 + (a1 - a0) * (k / segs_per_corner)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts


def create_extruded_rounded_slab(name, width, height, depth, radius, bevel_w=0.012, bevel_segs=5):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    pts = rounded_rect_points(width, height, radius, segs_per_corner=16)
    z0 = -depth * 0.5
    z1 = depth * 0.5

    bottom_verts = [bm.verts.new((x, y, z0)) for (x, y) in pts]
    top_verts = [bm.verts.new((x, y, z1)) for (x, y) in pts]

    bm.faces.new(list(reversed(bottom_verts)))
    bm.faces.new(top_verts)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bottom_verts[i], bottom_verts[j], top_verts[j], top_verts[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True

    if bevel_w > 0:
        bev = obj.modifiers.new("Bevel", "BEVEL")
        bev.width = bevel_w
        bev.segments = bevel_segs
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(32)

    return obj


def create_rounded_screen_plane(name, width, height, radius, z_offset):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    pts = rounded_rect_points(width, height, radius, segs_per_corner=16)

    center = bm.verts.new((0.0, 0.0, z_offset))
    ring = [bm.verts.new((x, y, z_offset)) for (x, y) in pts]
    n = len(ring)
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((center, ring[i], ring[j]))
        for loop in f.loops:
            co = loop.vert.co
            u = (co.x + width * 0.5) / width
            v = (co.y + height * 0.5) / height
            loop[uv_layer].uv = (u, v)

    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def make_titanium_material(name="PhoneTitanium"):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.032, 0.036, 0.044, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.88
    bsdf.inputs["Roughness"].default_value = 0.24
    bsdf.inputs["Specular"].default_value = 0.65

    tex_coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 180.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.6

    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.2
    ramp.color_ramp.elements[0].color = (0.18, 0.18, 0.18, 1.0)
    ramp.color_ramp.elements[1].position = 0.8
    ramp.color_ramp.elements[1].color = (0.30, 0.30, 0.30, 1.0)

    links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])
    return mat


def make_bezel_glass_material(name="PhoneBezelGlass"):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.005, 0.006, 0.009, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.05
    bsdf.inputs["Specular"].default_value = 0.7
    bsdf.inputs["Clearcoat"].default_value = 1.0
    bsdf.inputs["Clearcoat Roughness"].default_value = 0.03
    return mat


def make_oled_screen_material(name, image_path, emission_strength=1.24):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    mix = nodes.new("ShaderNodeMixShader")
    emit = nodes.new("ShaderNodeEmission")
    gloss = nodes.new("ShaderNodeBsdfGlossy")
    lw = nodes.new("ShaderNodeLayerWeight")
    math_mul = nodes.new("ShaderNodeMath")
    tex = nodes.new("ShaderNodeTexImage")
    tex.name = "ScreenImageTex"

    img = bpy.data.images.load(image_path, check_existing=True)
    img.colorspace_settings.name = "sRGB"
    tex.image = img
    tex.extension = "CLIP"

    emit.inputs["Strength"].default_value = emission_strength
    gloss.inputs["Color"].default_value = (0.95, 0.98, 1.0, 1.0)
    gloss.inputs["Roughness"].default_value = 0.045
    lw.inputs["Blend"].default_value = 0.12

    math_mul.operation = "MULTIPLY"
    math_mul.inputs[1].default_value = 0.14

    links.new(tex.outputs["Color"], emit.inputs["Color"])
    links.new(lw.outputs["Fresnel"], math_mul.inputs[0])
    links.new(math_mul.outputs["Value"], mix.inputs["Fac"])
    links.new(emit.outputs["Emission"], mix.inputs[1])
    links.new(gloss.outputs["BSDF"], mix.inputs[2])
    links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def make_slate_floor_material(name="StudioSlate"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.026, 0.032, 0.042, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.22
    bsdf.inputs["Specular"].default_value = 0.62

    coord = nodes.new("ShaderNodeTexCoord")
    noise1 = nodes.new("ShaderNodeTexNoise")
    noise1.inputs["Scale"].default_value = 9.0
    noise1.inputs["Detail"].default_value = 10.0
    noise1.inputs["Roughness"].default_value = 0.65

    noise2 = nodes.new("ShaderNodeTexNoise")
    noise2.inputs["Scale"].default_value = 65.0
    noise2.inputs["Detail"].default_value = 8.0
    noise2.inputs["Roughness"].default_value = 0.7

    mix_n = nodes.new("ShaderNodeMixRGB")
    mix_n.inputs["Fac"].default_value = 0.35

    ramp_r = nodes.new("ShaderNodeValToRGB")
    ramp_r.color_ramp.elements[0].position = 0.25
    ramp_r.color_ramp.elements[0].color = (0.22, 0.22, 0.22, 1.0)
    ramp_r.color_ramp.elements[1].position = 0.78
    ramp_r.color_ramp.elements[1].color = (0.48, 0.48, 0.48, 1.0)

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.06
    bump.inputs["Distance"].default_value = 0.01

    links.new(coord.outputs["Object"], noise1.inputs["Vector"])
    links.new(coord.outputs["Object"], noise2.inputs["Vector"])
    links.new(noise1.outputs["Fac"], mix_n.inputs["Color1"])
    links.new(noise2.outputs["Fac"], mix_n.inputs["Color2"])
    links.new(mix_n.outputs["Color"], ramp_r.inputs["Fac"])
    links.new(ramp_r.outputs["Color"], bsdf.inputs["Roughness"])
    links.new(mix_n.outputs["Color"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_brushed_metal_surface_material(name="BrushedAluminum"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.026, 0.032, 0.043, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.52
    bsdf.inputs["Specular"].default_value = 0.55

    coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.5, 42.0, 1.0)
    mapping.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(-14.0))

    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 26.0
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.65

    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.28, 0.28, 0.28, 1.0)
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = (0.44, 0.44, 0.44, 1.0)

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.025
    bump.inputs["Distance"].default_value = 0.005

    links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def create_smartphone(name, screen_img_path, emission_strength=1.24):
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)

    body_w, body_h, body_d = 1.54, 0.745, 0.082
    screen_w, screen_h = 1.464, 0.676

    chassis = create_extruded_rounded_slab(
        f"{name}_Chassis", body_w, body_h, body_d, radius=0.105, bevel_w=0.015, bevel_segs=5
    )
    chassis.data.materials.append(make_titanium_material())
    chassis.parent = root

    bezel = create_rounded_screen_plane(
        f"{name}_Bezel", body_w - 0.026, body_h - 0.026, radius=0.092, z_offset=body_d * 0.5 + 0.0005
    )
    bezel.data.materials.append(make_bezel_glass_material())
    bezel.parent = root

    screen = create_rounded_screen_plane(
        f"{name}_Screen", screen_w, screen_h, radius=0.072, z_offset=body_d * 0.5 + 0.0014
    )
    screen_mat = make_oled_screen_material(f"{name}_ScreenMat", screen_img_path, emission_strength)
    screen.data.materials.append(screen_mat)
    screen.parent = root

    ti_mat = make_titanium_material()
    for bx, bw, bname in [(0.26, 0.14, "Power"), (-0.18, 0.11, "VolUp"), (-0.33, 0.11, "VolDn")]:
        btn = create_extruded_rounded_slab(
            f"{name}_{bname}", bw, 0.014, 0.022, radius=0.005, bevel_w=0.003, bevel_segs=2
        )
        btn.location = (bx, body_h * 0.5 + 0.004, 0.0)
        btn.data.materials.append(ti_mat)
        btn.parent = root

    return root, screen_mat


def add_area_light(name, location, rotation_deg, energy, size_x, size_y, color=(1.0, 1.0, 1.0)):
    ldata = bpy.data.lights.new(name=name, type="AREA")
    ldata.energy = energy
    ldata.shape = "RECTANGLE"
    ldata.size = size_x
    ldata.size_y = size_y
    ldata.color = color
    lobj = bpy.data.objects.new(name, ldata)
    bpy.context.collection.objects.link(lobj)
    lobj.location = location
    lobj.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    return lobj


def aim_camera(cam_obj, target_vec):
    direction = Vector(target_vec) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def build_hero_scene(samples, res_scale):
    scene = reset_scene(1920, 1080)
    scene.cycles.samples = samples
    scene.render.resolution_percentage = res_scale

    bpy.ops.mesh.primitive_plane_add(size=18.0, location=(0.0, 0.0, 0.0))
    floor = bpy.context.active_object
    floor.name = "StudioSlateFloor"
    floor.data.materials.append(make_slate_floor_material())

    hero_screen = os.path.join(SCREENS_DIR, "hero.png")
    phone, _ = create_smartphone("HeroPhone", hero_screen, emission_strength=1.26)
    phone.location = (0.58, 0.05, 0.66)
    phone.rotation_euler = Euler((math.radians(74.0), math.radians(-11.0), math.radians(-15.0)), "XYZ")

    add_area_light("RimLight", (1.8, 1.9, 2.5), (138, 0, 150), energy=85.0, size_x=3.0, size_y=0.7, color=(0.74, 0.94, 1.0))
    add_area_light("KeyLight", (-1.4, -2.2, 2.8), (44, 0, -28), energy=52.0, size_x=2.8, size_y=1.8, color=(0.88, 0.94, 1.0))
    under = add_area_light("CyanUnderGlow", (0.58, -0.05, 0.34), (0, 0, 0), energy=11.0, size_x=1.4, size_y=0.65, color=(0.0, 0.88, 1.0))
    under.cycles_visibility.glossy = False
    under.cycles_visibility.camera = False

    cam_data = bpy.data.cameras.new("HeroCamera")
    cam_data.lens = 52.0
    cam_data.dof.use_dof = True
    cam_data.dof.focus_distance = 4.35
    cam_data.dof.aperture_fstop = 7.1
    cam_obj = bpy.data.objects.new("HeroCamera", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.location = (0.0, -4.35, 0.96)
    aim_camera(cam_obj, (0.04, 0.0, 0.56))

    blend_path = os.path.join(SCRIPT_DIR, "qrmote-hero.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"Saved {blend_path}")

    out_path = os.path.join(ASSETS_DIR, "hero-stage.jpg")
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    print(f"Rendered {out_path}")


def build_showcase_scene(samples, res_scale, only_slide=None):
    scene = reset_scene(1600, 900)
    scene.cycles.samples = samples
    scene.render.resolution_percentage = res_scale

    bpy.ops.mesh.primitive_plane_add(size=20.0, location=(0.0, 0.0, 0.0))
    floor = bpy.context.active_object
    floor.name = "BrushedStudioSurface"
    floor.data.materials.append(make_brushed_metal_surface_material())

    first_screen = os.path.join(SCREENS_DIR, SHOWCASE_SLIDES[0][1])
    phone, screen_mat = create_smartphone("ShowcasePhone", first_screen, emission_strength=1.24)
    # Hovering gently above the brushed dark surface, angled slightly for 3D depth while staying ultra-legible
    phone.location = (0.0, 0.0, 0.24)
    phone.rotation_euler = Euler((math.radians(16.0), math.radians(-2.5), math.radians(-3.5)), "XYZ")

    # Studio metallic edge rim + gentle key light + accent-matched diffuse pool under phone
    add_area_light("TopRimBar", (0.2, 2.5, 2.2), (132, 0, 175), energy=80.0, size_x=3.4, size_y=0.65, color=(0.82, 0.93, 1.0))
    add_area_light("LeftSoftFill", (-2.6, -1.6, 2.0), (48, 0, -54), energy=36.0, size_x=2.2, size_y=1.4, color=(0.88, 0.94, 1.0))
    accent_light = add_area_light("AccentUnderGlow", (0.0, -0.05, 0.16), (0, 0, 0), energy=6.5, size_x=1.55, size_y=0.75, color=SHOWCASE_SLIDES[0][2])
    accent_light.cycles_visibility.glossy = False
    accent_light.cycles_visibility.camera = False

    cam_data = bpy.data.cameras.new("ShowcaseCamera")
    cam_data.lens = 58.0
    cam_obj = bpy.data.objects.new("ShowcaseCamera", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.location = (0.0, -1.55, 2.95)
    aim_camera(cam_obj, (0.0, 0.02, 0.20))

    blend_path = os.path.join(SCRIPT_DIR, "qrmote-showcase.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"Saved {blend_path}")

    tex_node = screen_mat.node_tree.nodes.get("ScreenImageTex")
    for slide_id, fname, glow_rgb in SHOWCASE_SLIDES:
        if only_slide and slide_id != only_slide:
            continue
        img_path = os.path.join(SCREENS_DIR, fname)
        img = bpy.data.images.load(img_path, check_existing=True)
        img.colorspace_settings.name = "sRGB"
        tex_node.image = img
        accent_light.data.color = glow_rgb

        out_path = os.path.join(LAYOUTS_OUT_DIR, f"{slide_id}.jpg")
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        print(f"Rendered {out_path}")


def main():
    scene_mode, samples, res_scale, only_slide = parse_args()
    if scene_mode in ("all", "hero"):
        build_hero_scene(samples, res_scale)
    if scene_mode in ("all", "showcase"):
        build_showcase_scene(samples, res_scale, only_slide=only_slide)


if __name__ == "__main__":
    main()
