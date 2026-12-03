"""Make a synthetic Tripo-like GLB from a scripted character, to test the converter while the Tripo Studio
connector is not available.

What Tripo hands back, and what this imitates: one dense, smooth-shaded, fused mesh (tens of thousands of
triangles), UV-unwrapped, with its colours in a base-colour image texture (with some noise and a colour
cast, as generated textures have), facing some arbitrary way, centred in a 1 m cube rather than standing
on the floor at real size, and a node transform that is not identity.

    bash $SKILL/scripts/bl.sh tools/blender/tripo/make_fixture.py -- <character> [options]

Options:
  --yaw DEG        turn the model by DEG about +Z (counter-clockwise seen from above); the converter needs
                   yaw_deg = -DEG to undo it (written to <name>.fixture.json as correct_yaw_deg)
  --tris N         triangle count of the dense mesh (default 40000)
  --tex PX         texture size (default 1024)
  --voxel-cm CM    voxel size of the remesh that fuses the parts (default: largest dimension / 220)
  --seed N         noise seed (default 7)
  --meshopt        also write <name>_meshopt.glb, compressed with glTF Transform (EXT_meshopt_compression)
  --segmented      write <name>_segmented.glb instead: one closed mesh per original part with generic
                   names (mesh_0, mesh_1, ... in shuffled order) and no texture, as Tripo's part
                   generation returns it (it only runs with texture off), plus
                   <name>_segmented.spec.json mapping those names to parts. Its colours come from the
                   plain fixture made with the same --yaw (convert.py --colour-from <name>.glb)
  --out DIR        output folder (default tools/blender/tripo/build/fixtures)
"""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

import blkit as bk

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tripolib as tl  # noqa: E402

CM = 0.01


def parse():
    ap = argparse.ArgumentParser(prog="make_fixture.py")
    ap.add_argument("character")
    ap.add_argument("--yaw", type=float, default=90.0)
    ap.add_argument("--tris", type=int, default=40000)
    ap.add_argument("--tex", type=int, default=1024)
    ap.add_argument("--voxel-cm", type=float, default=None)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--meshopt", action="store_true")
    ap.add_argument("--segmented", action="store_true")
    ap.add_argument("--out", default=os.path.join(tl.BUILD, "fixtures"))
    return ap.parse_args(bk.args())


def copy_obj(o, name):
    c = o.copy()
    c.data = o.data.copy()
    c.name = name
    bpy.context.scene.collection.objects.link(c)
    return c


def remesh(o, voxel, target):
    """Fuse into one watertight surface (voxel remesh), then reduce to about `target` triangles."""
    m = o.modifiers.new("remesh", "REMESH")
    m.mode = "VOXEL"
    m.voxel_size = voxel
    m.adaptivity = 0.0
    m.use_smooth_shade = True
    bk.apply_modifiers(o)
    tris = bk.tri_count([o])
    if tris > target:
        d = o.modifiers.new("decimate", "DECIMATE")
        d.ratio = target / tris
        d.use_collapse_triangulate = True
        bk.apply_modifiers(o)
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    o.data.update()
    return o


def smart_uv(o):
    bk.select([o], o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
    bpy.ops.object.mode_set(mode="OBJECT")


def emission_material(name, hexcol):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    lin = tl.srgb_to_linear(tl.hex_rgb(hexcol))
    em.inputs["Color"].default_value = (*lin, 1.0)
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return m


def textured_material(img):
    m = bpy.data.materials.new("tripo_material")
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    p = nt.nodes.new("ShaderNodeBsdfPrincipled")
    p.inputs["Roughness"].default_value = 0.8
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(p.outputs[0], out.inputs["Surface"])
    nt.nodes.active = tex   # the bake target; linked to Base Color after the bake (no circular read)
    return m


def link_texture(mat):
    nt = mat.node_tree
    tex = next(n for n in nt.nodes if n.type == "TEX_IMAGE")
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    nt.links.new(tex.outputs["Color"], p.inputs["Base Color"])


def bake(dense, sources, roles, voxel, tex_px):
    """Project the scripted model's flat role colours onto the dense mesh's texture (Cycles EMIT bake,
    selected to active), so every texel holds the colour of the original surface under it."""
    for o in sources:
        for slot in o.material_slots:
            role = slot.material.name.split(".")[0] if slot.material else None
            if role in roles:
                slot.material = emission_material("bake_" + role, roles[role])
    img = bpy.data.images.new("tripo_basecolor", tex_px, tex_px, alpha=False)
    dense.data.materials.clear()
    dense.data.materials.append(textured_material(img))
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 1
    b = s.render.bake
    b.use_selected_to_active = True
    b.cage_extrusion = 3 * voxel
    b.max_ray_distance = 0.0
    b.margin = 8
    b.target = "IMAGE_TEXTURES"
    b.use_clear = True
    bk.select(sources + [dense], dense)
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=True, cage_extrusion=3 * voxel, margin=8)
    link_texture(dense.data.materials[0])
    return img


def add_noise(img, seed):
    """What generated textures look like next to flat paint: slow light and dark patches, grain, and a warm
    cast. The converter has to see through all three."""
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    rng = np.random.default_rng(seed)
    grid = rng.normal(0.0, 1.0, (9, 9))
    ys = np.linspace(0, 8, h)
    xs = np.linspace(0, 8, w)
    y0 = np.minimum(ys.astype(int), 7)
    x0 = np.minimum(xs.astype(int), 7)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    g00 = grid[y0][:, x0]
    g01 = grid[y0][:, x0 + 1]
    g10 = grid[y0 + 1][:, x0]
    g11 = grid[y0 + 1][:, x0 + 1]
    slow = (g00 * (1 - fx) + g01 * fx) * (1 - fy) + (g10 * (1 - fx) + g11 * fx) * fy
    rgb = px[..., :3] * (1.0 + 0.06 * slow)[..., None]
    rgb = rgb * np.array([1.03, 1.0, 0.97]) + rng.normal(0.0, 0.02, rgb.shape)
    px[..., :3] = np.clip(rgb, 0.0, 1.0)
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()


def export(objs, path, textured=True):
    for o in objs:
        o.data.validate()   # the remesh-and-collapse can leave a degenerate face the exporter warns about
    bk.select(objs, objs[0])
    kw = {}
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    if "export_image_quality" in props:
        kw["export_image_quality"] = 90
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_texcoords=textured, export_normals=True,
                              export_materials="EXPORT" if textured else "NONE", export_image_format="JPEG",
                              export_animations=False,
                              export_cameras=False, export_lights=False, export_extras=False,
                              export_draco_mesh_compression_enable=False, **kw)
    tl.log("wrote %s (%.0f kB)" % (path, os.path.getsize(path) / 1024))


def main():
    a = parse()
    name = a.character
    spec_parts = tl.load_json(tl.parts_json_path(name))
    roles = spec_parts["roles"]
    os.makedirs(a.out, exist_ok=True)
    bk.reset()
    src = bk.import_file(os.path.join(tl.MODELS, name + ".glb"))
    bpy.context.view_layer.update()
    meshes = [o for o in src if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in [o for o in src if o.type != "MESH"]:
        bpy.data.objects.remove(o)
    for o in meshes:
        bk.apply_transforms(o, location=True)
    lo, hi = bk.bounds(meshes)
    maxdim = max(hi - lo)
    voxel = a.voxel_cm * CM if a.voxel_cm else maxdim / 220
    tl.log("%s: %d parts, %.1f cm across, voxel %.2f cm" % (name, len(meshes), maxdim * 100, voxel * 100))

    if a.segmented:
        areas = {o.name: sum(p.area for p in o.data.polygons) for o in meshes}
        total = sum(areas.values())
        pieces = []
        for o in meshes:
            c = copy_obj(o, "seg_" + o.name)
            remesh(c, voxel, max(400, int(a.tris * areas[o.name] / total)))
            attr = c.data.attributes.new("seg_index", "INT", "FACE")
            attr.data.foreach_set("value", [len(pieces)] * len(c.data.polygons))
            pieces.append((o.name, c))
        dense = bk.join([c for _, c in pieces], "tripo_mesh")
    else:
        copies = [copy_obj(o, "fuse_" + o.name) for o in meshes]
        dense = bk.join(copies, "tripo_mesh") if len(copies) > 1 else copies[0]
        remesh(dense, voxel, a.tris)
    dense.data.name = "tripo_mesh"
    tl.log("dense mesh: %d triangles" % bk.tri_count([dense]))

    smart_uv(dense)
    img = bake(dense, meshes, roles, voxel, a.tex)
    add_noise(img, a.seed)
    for o in meshes:
        bpy.data.objects.remove(o)

    # Tripo-like placement: turned by `yaw`, centred on the origin, fitted to a 1 m cube; the node carries
    # a scale of 0.5 over mesh data at twice the size, so the converter has to apply transforms
    me = dense.data
    me.transform(Matrix.Rotation(math.radians(a.yaw), 4, "Z"))
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(0), co.max(0)
    k = 1.0 / max(hi - lo)
    me.transform(Matrix.Diagonal((2 * k, 2 * k, 2 * k, 1)) @ Matrix.Translation(-(lo + hi) / 2))
    me.update()
    dense.scale = (0.5, 0.5, 0.5)
    bpy.context.view_layer.update()

    info = {"character": name, "source": "assets/models/%s.glb" % name, "yaw_applied_deg": a.yaw,
            "correct_yaw_deg": (-a.yaw) % 360, "fit": "centred, largest side 1 m (scale %.4f)" % k,
            "scale_applied": round(k, 5), "node_scale": 0.5, "tris": bk.tri_count([dense]),
            "texture_px": a.tex, "voxel_cm": round(voxel * 100, 3), "seed": a.seed}
    if a.segmented:
        # one object per original part, generic names in shuffled order, as a segmented Tripo result
        order = np.random.default_rng(a.seed).permutation(len(pieces))
        seg = np.empty(len(me.polygons), np.int64)
        me.attributes["seg_index"].data.foreach_get("value", seg)
        objs, mapping = [], {}
        for new_i, old_i in enumerate(order):
            part = pieces[old_i][0]
            o = copy_obj(dense, "mesh_%d" % new_i)
            o.data.name = "mesh_%d" % new_i
            bm = bmesh.new()
            bm.from_mesh(o.data)
            layer = bm.faces.layers.int.get("seg_index")
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != old_i], context="FACES")
            bm.to_mesh(o.data)
            bm.free()
            o.data.attributes.remove(o.data.attributes["seg_index"])
            objs.append(o)
            mapping["mesh_%d" % new_i] = part
        bpy.data.objects.remove(dense)
        out = os.path.join(a.out, name + "_segmented.glb")
        export(objs, out, textured=False)
        raw = tl.load_json(os.path.join(tl.SPECS, "fixtures", name + ".json"))
        raw["parts"]["mesh_names"] = mapping
        raw["tripo"]["notes"] = ("test fixture: untextured segmented copy of the scripted model "
                                 "(make_fixture.py --segmented); colours from %s.glb" % name)
        with open(os.path.join(a.out, name + "_segmented.spec.json"), "w") as f:
            json.dump(raw, f, indent=1)
        info.update(segmented=True, textured=False, colour_from=name + ".glb", mesh_names=mapping)
        with open(os.path.join(a.out, name + "_segmented.fixture.json"), "w") as f:
            json.dump(info, f, indent=1)
        return
    out = os.path.join(a.out, name + ".glb")
    export([dense], out)
    if a.meshopt:
        mo = os.path.join(a.out, name + "_meshopt.glb")
        tl.gltf_transform(["meshopt", out, mo])
        used = tl.compression(mo)
        if "EXT_meshopt_compression" not in used:
            raise SystemExit("meshopt copy is not meshopt-compressed: %s" % used)
        info["meshopt_copy"] = os.path.basename(mo)
        tl.log("wrote %s (%s, %.0f kB)" % (mo, ", ".join(used), os.path.getsize(mo) / 1024))
    with open(os.path.join(a.out, name + ".fixture.json"), "w") as f:
        json.dump(info, f, indent=1)


main()
