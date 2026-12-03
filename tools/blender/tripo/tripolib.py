"""Shared pieces of the Tripo converter (tools/blender/tripo): paths, specs, colour science and the glTF
Transform decode step. Plain Python plus numpy, so it imports both inside Blender (through the Blender
skill's bl.sh, which puts this folder on sys.path) and from the system Python (make_specs.py).

A spec (specs/<character>.json) says how a Tripo GLB of one character becomes the contract model: which
way it faces, how it is scaled, how texture colours map to the palette roles and which faces go to which
part. Every field and its default is in DEFAULTS below and documented in README.md ("Spec fields").
"""
import copy
import fnmatch
import json
import os
import re
import shutil
import struct
import subprocess

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
CHARACTERS = os.path.join(REPO, "tools", "blender", "characters")
SPECS = os.path.join(HERE, "specs")
BUILD = os.path.join(HERE, "build")
MODELS = os.path.join(REPO, "assets", "models")
CHARACTER_NAMES = ["player", "gloop", "shellback", "wisp", "boomtoad", "stringer", "sparkeel", "sporequeen"]

# glTF Transform, pinned: `dequantize` reads meshopt / Draco / quantized files (decoding them on read) and
# writes plain float accessors with none of those extensions (checked by decode() below).
GLTF_TRANSFORM = ["npx", "--yes", "@gltf-transform/cli@4.5.1"]
COMPRESSION_EXT = ("EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_draco_mesh_compression")
QUANTIZATION_EXT = ("KHR_mesh_quantization",)

DEFAULTS = {
    "character": None,
    "parts_json": None,                 # default tools/blender/characters/<character>/parts.json
    "tripo": {"task_id": None, "prompt": None, "request": None, "source_glb": None, "notes": ""},
    "orient": {"yaw_deg": 0, "auto_yaw": False, "auto_yaw_margin": 0.02},
    "scale": {"mode": "height", "size_tol": 0.15},
    "ref_box_cm": None,                 # {"lo": [x, y, z], "hi": [x, y, z]}: where the geometry must sit
    "mesh": {
        "merge_dist_rel": 1e-5,         # weld vertices closer than this fraction of the model size
        "min_dense_tris": 20000,        # subdivide coarse inputs (Smart Mesh) up to this before sampling
        "fuse_voxel_rel": 0.006,        # --fuse: voxel size of the remesh, as a fraction of the model size
        "fuse_open_rel": 0.002,         # --fuse auto: fuse when more than this share of edges is open
        "tri_target": 0.9,              # fraction of parts.json max_tris to aim for
        "min_part_tris": 24,
        "part_tri_weights": {},         # {"leg_L0": 1.5}: more (or fewer) triangles for a part
        "area_exponent": 0.8,           # budget share grows with part area ** this (small parts get more)
        "boundary_weight": 1.0,         # decimation weight where two roles meet (0 keeps, 1 collapses freely)
        "rim_weight": 1.0,              # decimation weight on the rim where a part was cut from its neighbour
    },
    "colour": {
        "lightness_weight": 0.75,       # Lab distance with L scaled by this (textures carry baked shading)
        "weights": {},                  # {"pal_eye": 1.3}: a role's distance is divided by its weight
        "anchors": {},                  # {"pal_eye": ["#101418"]}: extra texture colours that mean this role
        "samples_per_face": 4,          # 1 (centre) or 4 (centre and three inner points)
        "dense_majority_passes": 2,     # majority filter on the dense mesh
        "majority_passes": 1,           # speckle filter on each reduced part
        "default_role": None,           # role for faces with no colour source; default: first role
        "enforce_part_roles": True,     # a face may only take a role its part lists in parts.json
        "min_role_faces": 2,            # a role the texture never shows is forced onto this many faces
    },
    "parts": {
        "default": "body",              # unclaimed faces go here ("nearest": the nearest region)
        "reach": 0.06,                  # unclaimed faces this close (normalized) to a region join it
        "island_keep": 0.25,            # stray pieces of a part smaller than this fraction of its main
                                        # piece go to the part around them
        "mesh_names": {},               # {"<input mesh name or glob>": "<part>"} for segmented inputs
        "regions": [],
    },
    "plan_note": "",                    # why the regions are ordered as they are (make_specs.py's plan)
}

REGION_KEYS = {"part", "match", "box", "boxes", "box_cm", "boxes_cm", "shape", "roles", "min_overlap",
               "split_overlap", "note"}


def log(*a):
    print("[tripo]", *a, flush=True)


# ---------------------------------------------------------------------------------------------- specs
def parts_json_path(character):
    return os.path.join(CHARACTERS, character, "parts.json")


def load_json(path):
    with open(path) as f:
        return json.load(f)


def _merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict) and k not in ("weights", "anchors", "mesh_names",
                                                                               "part_tri_weights"):
            out[k] = _merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


def ref_box_from_parts(pj):
    """Union of the parts' bounding boxes in cm: the box the scripted model fills, so a converted model
    lands where the joints in parts.json expect it (the player's box is centred 2 cm behind the origin)."""
    lo = [1e9] * 3
    hi = [-1e9] * 3
    for p in pj["parts"]:
        s, q = p["size_cm"], p["position_cm"]
        a = [q[0] - s[0] / 2, q[1] - s[1] / 2, q[2]]
        b = [q[0] + s[0] / 2, q[1] + s[1] / 2, q[2] + s[2]]
        lo = [min(x, y) for x, y in zip(lo, a)]
        hi = [max(x, y) for x, y in zip(hi, b)]
    return {"lo": [round(x, 2) for x in lo], "hi": [round(x, 2) for x in hi]}


def load_spec(character, path=None):
    """The spec merged over DEFAULTS, with parts.json loaded as spec['_parts'] and every reference to a
    part or role checked. Raises SystemExit with a readable message on a bad spec."""
    path = path or os.path.join(SPECS, character + ".json")
    raw = load_json(path) if os.path.exists(path) else {}
    if not raw:
        log("no spec at %s: using defaults (regions only from mesh names, everything else to 'body')" % path)
    spec = _merge(DEFAULTS, raw)
    spec["character"] = spec.get("character") or character
    if spec["character"] != character:
        raise SystemExit("spec %s is for %s, not %s" % (path, spec["character"], character))
    pj_path = spec.get("parts_json") or parts_json_path(character)
    if not os.path.isabs(pj_path):
        pj_path = os.path.join(REPO, pj_path)
    pj = load_json(pj_path)
    spec["_parts"] = pj
    spec["_path"] = path
    if not spec.get("ref_box_cm"):
        spec["ref_box_cm"] = ref_box_from_parts(pj)
    validate(spec)
    return spec


def validate(spec):
    pj = spec["_parts"]
    parts = [p["name"] for p in pj["parts"]]
    roles = list(pj["roles"])
    bad = ["unknown top-level key %r" % k for k in spec if k not in DEFAULTS and not k.startswith("_")]
    ps = spec["parts"]
    if ps["default"] not in parts + ["nearest"]:
        bad.append("parts.default %r is not a part (or 'nearest')" % ps["default"])
    if ps["default"] == "nearest" and not ps["regions"]:
        bad.append("parts.default 'nearest' needs regions to be near to")
    for k, v in ps["mesh_names"].items():
        if v not in parts:
            bad.append("parts.mesh_names[%r] = %r is not a part" % (k, v))
    for i, r in enumerate(ps["regions"]):
        unknown = set(r) - REGION_KEYS
        if unknown:
            bad.append("region %d: unknown keys %s" % (i, sorted(unknown)))
        if r.get("part") not in parts:
            bad.append("region %d: part %r is not in parts.json" % (i, r.get("part")))
        if r.get("match", "box") not in ("box", "island"):
            bad.append("region %d: match must be 'box' or 'island'" % i)
        if r.get("shape", "box") not in ("box", "ellipsoid"):
            bad.append("region %d: shape must be 'box' or 'ellipsoid'" % i)
        if not any(k in r for k in ("box", "boxes", "box_cm", "boxes_cm")):
            bad.append("region %d (%s): no box" % (i, r.get("part")))
        for role in r.get("roles") or []:
            if role not in roles:
                bad.append("region %d (%s): role %r is not in parts.json" % (i, r.get("part"), role))
    col = spec["colour"]
    for k in list(col["weights"]) + list(col["anchors"]):
        if k not in roles:
            bad.append("colour: %r is not a role" % k)
    if col["default_role"] and col["default_role"] not in roles:
        bad.append("colour.default_role %r is not a role" % col["default_role"])
    for k in spec["mesh"]["part_tri_weights"]:
        if k not in parts:
            bad.append("mesh.part_tri_weights: %r is not a part" % k)
    if spec["scale"]["mode"] not in ("height", "box"):
        bad.append("scale.mode must be 'height' or 'box'")
    yaw = spec["orient"]["yaw_deg"]
    if not isinstance(yaw, (int, float)):
        bad.append("orient.yaw_deg must be a number")
    if bad:
        raise SystemExit("spec %s: %s" % (spec.get("_path"), "; ".join(bad)))


def region_boxes(region, ref_box):
    """A region's boxes in normalized coordinates (x, y in -0.5..0.5 about the box centre, z 0..1 from the
    floor of the box). *_cm boxes are converted with the reference box from the spec."""
    lo, hi = np.array(ref_box["lo"], float), np.array(ref_box["hi"], float)
    c = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    ext = hi - lo
    out = []
    for key in ("box", "boxes"):
        if key in region:
            bs = [region[key]] if key == "box" else region[key]
            out += [(np.array(b[0], float), np.array(b[1], float)) for b in bs]
    for key in ("box_cm", "boxes_cm"):
        if key in region:
            bs = [region[key]] if key == "box_cm" else region[key]
            out += [((np.array(b[0], float) - c) / ext, (np.array(b[1], float) - c) / ext) for b in bs]
    return [(np.minimum(a, b), np.maximum(a, b)) for a, b in out]


def mesh_part(name, mapping):
    """The part a source mesh maps to: exact name first, then glob patterns, ignoring Blender's .001."""
    base = re.sub(r"\.\d{3}$", "", name)
    for k, v in mapping.items():
        if k in (name, base):
            return v
    for k, v in mapping.items():
        if fnmatch.fnmatchcase(name, k) or fnmatch.fnmatchcase(base, k):
            return v
    return None


# ---------------------------------------------------------------------------------------------- colour
def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], float)


def srgb_to_linear(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(np.asarray(c, float), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


_M = np.array([[0.4124564, 0.3575761, 0.1804375],
               [0.2126729, 0.7151522, 0.0721750],
               [0.0193339, 0.1191920, 0.9503041]])
_WHITE = np.array([0.95047, 1.0, 1.08883])


def srgb_to_lab(rgb):
    """CIELAB (D65) of display sRGB values in 0..1, any leading shape (..., 3)."""
    xyz = srgb_to_linear(rgb) @ _M.T / _WHITE
    e = 216 / 24389
    k = 24389 / 27
    f = np.where(xyz > e, np.cbrt(np.maximum(xyz, 0)), (k * xyz + 16) / 116)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], -1)


def hex_lab(h):
    return srgb_to_lab(hex_rgb(h))


class Palette:
    """Nearest palette role in CIELAB, with lightness down-weighted (generated textures carry baked
    shading), per-role weights (a role's distance is divided by its weight) and extra anchor colours."""

    def __init__(self, roles, colour_spec):
        self.roles = list(roles)
        self.hex = [roles[r] for r in self.roles]
        self.kl = float(colour_spec["lightness_weight"])
        labs, owner = [], []
        for i, r in enumerate(self.roles):
            labs.append(hex_lab(roles[r]))
            owner.append(i)
            for h in colour_spec["anchors"].get(r, []):
                labs.append(hex_lab(h))
                owner.append(i)
        self.labs = np.array(labs)
        self.owner = np.array(owner)
        self.weight = np.array([float(colour_spec["weights"].get(r, 1.0)) for r in self.roles])
        self.role_lab = np.array([hex_lab(roles[r]) for r in self.roles])

    def distances(self, lab):
        """(N, R) distance from each Lab colour to each role (the nearest of its anchors)."""
        lab = np.asarray(lab, float).reshape(-1, 3)
        d = lab[:, None, :] - self.labs[None, :, :]
        d[..., 0] *= self.kl
        dist = np.sqrt((d ** 2).sum(-1))
        out = np.full((len(lab), len(self.roles)), np.inf)
        for j, i in enumerate(self.owner):
            out[:, i] = np.minimum(out[:, i], dist[:, j])
        return out / self.weight[None, :]

    def nearest(self, lab, allowed=None):
        d = self.distances(lab)
        if allowed is not None:
            mask = np.zeros(len(self.roles), bool)
            mask[list(allowed)] = True
            d[:, ~mask] = np.inf
        return d.argmin(1)


# ---------------------------------------------------------------------------------------------- glTF files
def gltf_json(path):
    with open(path, "rb") as f:
        head = f.read(12)
        if head[:4] != b"glTF":
            f.seek(0)
            return json.loads(f.read().decode("utf-8"))
        n, _ = struct.unpack("<I4s", f.read(8))
        return json.loads(f.read(n))


def compression(path):
    """Compression and quantization extensions a glTF file uses (empty when it is plain, or not glTF)."""
    if os.path.splitext(path)[1].lower() not in (".glb", ".gltf"):
        return []
    g = gltf_json(path)
    used = set(g.get("extensionsUsed", [])) | set(g.get("extensionsRequired", []))
    return sorted(e for e in used if e in COMPRESSION_EXT + QUANTIZATION_EXT)


def gltf_transform(args, cwd=None):
    """Run the pinned glTF Transform CLI (fetched by npx on first use; needs Node and network once)."""
    if not shutil.which(GLTF_TRANSFORM[0]):
        raise SystemExit("npx not found: install Node.js to decode or compress glTF files")
    cmd = GLTF_TRANSFORM + list(args)
    log("$ " + " ".join(cmd))
    r = subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for line in r.stdout.splitlines():
        if line.strip() and "npm warn" not in line:
            log("  " + line.strip())
    if r.returncode:
        raise SystemExit("glTF Transform failed (%d): %s" % (r.returncode, " ".join(cmd)))


def decode(src, dst):
    """Write an uncompressed, unquantized copy of src: `gltf-transform dequantize` decodes meshopt and
    Draco on read and writes plain float accessors. The result is checked, not trusted."""
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    gltf_transform(["dequantize", os.path.abspath(src), os.path.abspath(dst)])
    left = compression(dst)
    if left:
        raise SystemExit("decode left %s in %s" % (left, dst))
    log("decoded %s -> %s (%s)" % (os.path.basename(src), dst, ", ".join(compression(src)) or "plain"))
    return dst


def find_bl_sh():
    """The Blender skill's bl.sh: next to blkit when running inside Blender, else BLENDER_SKILL or the
    first match under ~/.claude/skills (the same search as tools/blender/characters/build_all.sh)."""
    try:
        import blkit
        p = os.path.join(os.path.dirname(os.path.abspath(blkit.__file__)), "bl.sh")
        if os.path.exists(p):
            return p
    except ImportError:
        pass
    skill = os.environ.get("BLENDER_SKILL")
    if skill and os.path.exists(os.path.join(skill, "scripts", "bl.sh")):
        return os.path.join(skill, "scripts", "bl.sh")
    root = os.path.expanduser("~/.claude/skills")
    for dirpath, _, files in os.walk(root):
        if "bl.sh" in files and dirpath.endswith(os.path.join("blender", "scripts")):
            return os.path.join(dirpath, "bl.sh")
    raise SystemExit("Blender skill not found: set BLENDER_SKILL to the folder that holds scripts/bl.sh")
