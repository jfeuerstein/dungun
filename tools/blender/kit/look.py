"""Review look shared by overview.py and sample_room.py: a stand-in for the game's Sable renderer so the kit can
be judged the way it will be seen. Hard sun plus flat ambient (lit faces near their hex colour, shadow faces
about half), black ink lines from Freestyle silhouettes and creases, pal_glow unlit, dark background, colours
shown as their hex values (Standard view transform). It is only an approximation: the game draws its own ink
from depth and normals and its own two-tone shading."""
import math

import bpy

import blkit as bk

INK = "#1d1a24"
BACKGROUND = "#141218"
AMBIENT = "#c4c4cc"
CAMERA_ELEVATION = 55.0


def world(ambient=0.45):
    """Ambient light from a uniform grey sky, but a dark backdrop where the camera sees the sky."""
    s = bpy.context.scene
    w = bpy.data.worlds.new("review")
    s.world = w
    if w.node_tree is None:
        w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    mix = nt.nodes.new("ShaderNodeMixShader")
    lp = nt.nodes.new("ShaderNodeLightPath")
    amb = nt.nodes.new("ShaderNodeBackground")
    bg = nt.nodes.new("ShaderNodeBackground")
    amb.inputs[0].default_value = bk.rgba(AMBIENT)
    amb.inputs[1].default_value = ambient
    bg.inputs[0].default_value = bk.rgba(BACKGROUND)
    bg.inputs[1].default_value = 1.0
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(amb.outputs[0], mix.inputs[1])
    nt.links.new(bg.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])


def ink(px=2.0, crease_deg=150.0):
    """Freestyle lines: silhouettes, borders and creases sharper than crease_deg (a 45-degree chamfer is 135)."""
    s = bpy.context.scene
    s.render.use_freestyle = True
    s.render.line_thickness_mode = "ABSOLUTE"
    s.render.line_thickness = 1.0
    fs = bpy.context.view_layer.freestyle_settings
    fs.crease_angle = math.radians(crease_deg)
    fs.use_culling = False
    ls = fs.linesets[0] if len(fs.linesets) else fs.linesets.new("ink")
    ls.select_by_visibility = True
    ls.visibility = "VISIBLE"
    ls.select_by_edge_types = True
    ls.select_silhouette = ls.select_border = ls.select_crease = True
    ls.select_external_contour = True
    if ls.linestyle is None:
        ls.linestyle = bpy.data.linestyles.new("ink")
    ls.linestyle.color = bk.rgba(INK)[:3]
    ls.linestyle.thickness = px


def unlit_glow():
    """pal_glow is effects geometry in the game (unlit): show it as its flat colour."""
    m = bpy.data.materials.get("pal_glow")
    if m and m.node_tree:
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                col = tuple(n.inputs["Base Color"].default_value)
                n.inputs["Base Color"].default_value = (0, 0, 0, 1)
                n.inputs["Emission Color"].default_value = col
                n.inputs["Emission Strength"].default_value = 1.0


def setup(size, line_px=2.0, quality="draft", sun_strength=2.3, sun_elevation=58, sun_azimuth=-40, ambient=0.45):
    bk.setup_render(size=size, quality=quality, look="Standard")
    world(ambient)
    for o in [o for o in bpy.context.scene.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(o, do_unlink=True)
    sun = bk.sun(strength=sun_strength, elevation=sun_elevation, azimuth=sun_azimuth, color="#fffaf0")
    sun.data.angle = math.radians(0.5)       # hard-edged shadows
    ink(line_px)
    unlit_glow()
    return sun


def view_direction(azimuth_deg=0.0, elevation_deg=CAMERA_ELEVATION):
    """Direction from the subject toward a camera that looks down at elevation_deg from the near (-y) side,
    swung azimuth_deg toward +x."""
    a, e = math.radians(azimuth_deg), math.radians(elevation_deg)
    return (math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))
