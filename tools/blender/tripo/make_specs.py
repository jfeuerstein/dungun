"""Write the starting spec for each character, tools/blender/tripo/specs/<character>.json, from its
parts.json. Plain Python (no Blender):

    python3 tools/blender/tripo/make_specs.py              # every character that has no spec yet
    python3 tools/blender/tripo/make_specs.py gloop --force   # rewrite one (loses hand edits)

The specs are meant to be edited by hand once a real Tripo model is in (see README.md, "Tuning a spec");
this script only gives each one a sound start, so it never overwrites a spec unless told to.

How the regions are derived (README.md, "Spec fields", explains each field):
  - every part gets a region: its parts.json box (position_cm is the base centre, size_cm the extent),
    padded by PAD (3 % of the largest overall dimension, at least 1.5 cm) unless the plan says not to,
    converted to normalized coordinates of the reference box (the union of the part boxes);
  - every region except the default part's only claims faces of the roles that part may carry, so a
    region drawn generously still leaves the body's colours to the body (the tunic hem inside the leg
    box stays on the body; only dark trouser and boot faces go to the leg);
  - order (first match wins) comes from the plan below: small and distinctively coloured parts first,
    then the core (the default part's own region, so limbs come loose from it), then the limbs, which
    are matched as islands (match "island": each connected piece left over goes whole to the limb whose
    box holds most of it), so a leg in a slightly different pose still comes out whole;
  - core parts that are roughly ellipsoids (spider body and abdomen) use shape "ellipsoid", inscribed in
    the padded box, which follows their surface better than the box corners where the legs start.
The plan is the only hand-made input: for each character, the region order, which parts are islands,
which keep their exact box, which are ellipsoids, and for the Spore Queen a trunk box (her stem's box
in parts.json spans the roots, 257 cm across; the trunk is the 72 cm between the arm joints).
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tripolib as tl  # noqa: E402

LEGS6 = ["leg_L0", "leg_L1", "leg_L2", "leg_R0", "leg_R1", "leg_R2"]
LEGS8 = ["leg_L0", "leg_L1", "leg_L2", "leg_L3", "leg_R0", "leg_R1", "leg_R2", "leg_R3"]

PLAN = {
    "gloop": {"order": ["eye_L", "eye_R"], "default": "body"},
    "player": {"order": ["leg_L", "leg_R", "head", "cape", "body", "arm_L", "arm_R"],
               "islands": ["arm_L", "arm_R"], "exact": ["head", "body"], "default": "body",
               "why": "the hood owns everything from its rim up (no padding down into the cape); the body box "
                      "is exact so the sleeves come loose from it as two islands"},
    "shellback": {"order": ["head", "body", "shell"] + LEGS6, "islands": LEGS6, "exact": ["body"],
                  "default": "body",
                  "why": "the head first; the dark underside slab (exact box) before the shell, so the shell's "
                         "reach cannot swallow it; the six tan feet under the rim are then separate islands"},
    "wisp": {"order": ["mask", "body", "tail", "arm_L", "arm_R"], "islands": ["arm_L", "arm_R"],
             "exact": ["body"], "default": "body",
             "why": "one colour for body, tail and sleeves: the robe box (exact) takes the middle, the tail "
                    "what hangs below it, the sleeves are the islands left at the sides"},
    "boomtoad": {"order": ["eye_L", "eye_R", "sac", "body", "leg_FL", "leg_FR", "leg_BL", "leg_BR"],
                 "ellipsoid": {"body": 1.0}, "exact": ["body"], "default": "body",
                 "why": "eyes and sac are told apart by colour; the body is claimed as the ellipsoid in its box "
                        "(a cut along its own surface), so the leg boxes only take the olive lumps outside it"},
    "stringer": {"order": ["body", "abdomen"] + LEGS8, "islands": LEGS8,
                 "ellipsoid": {"body": 1.03, "abdomen": 1.03}, "default": "body",
                 "why": "body and abdomen are ellipsoids; the eight legs are what is left, one island each"},
    "sparkeel": {"order": ["fin_L", "fin_R", "seg0", "seg1", "seg2", "seg3", "seg4", "seg5"],
                 "default": "nearest",
                 "why": "the fins are the yellow faces at seg1's sides; the segments are slices along the body, "
                        "and faces between slices go to the nearest"},
    "sporequeen": {"order": ["crown", "sac_0", "sac_1", "sac_2", "sac_3", "cap", "stem", "arm_L", "arm_R"],
                   "islands": ["arm_L", "arm_R"], "default": "stem",
                   "core_box_cm": {"stem": [[-36, -36, 0], [36, 36, 216]]},
                   "why": "crown, sacs and cap by colour and place; the trunk box (between the arm joints) frees "
                          "the arms as islands; roots and ruff stay with the stem"},
}

PROMPT_STYLE = ("stylised low-poly game character, chunky readable silhouette, flat matte colours with no "
                "texture detail, standing in a neutral pose, facing the camera, plain background")


def box_of(p):
    s, q = p["size_cm"], p["position_cm"]
    return [q[0] - s[0] / 2, q[1] - s[1] / 2, q[2]], [q[0] + s[0] / 2, q[1] + s[1] / 2, q[2] + s[2]]


def norm(pt, ref):
    lo, hi = ref["lo"], ref["hi"]
    c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]
    return [round((pt[k] - c[k]) / (hi[k] - lo[k]), 3) for k in range(3)]


def derive(name):
    pj = tl.load_json(tl.parts_json_path(name))
    plan = PLAN[name]
    ref = tl.ref_box_from_parts(pj)
    by = {p["name"]: p for p in pj["parts"]}
    pad = max(1.5, 0.03 * max(pj["overall_cm"]))
    regions = []
    for pname in plan["order"]:
        p = by[pname]
        lo, hi = plan.get("core_box_cm", {}).get(pname) or box_of(p)
        how = "core box from the plan" if pname in plan.get("core_box_cm", {}) else "parts.json box"
        if pname not in plan.get("exact", []) and pname not in plan.get("core_box_cm", {}):
            lo = [x - pad for x in lo]
            hi = [x + pad for x in hi]
            how += " + %.1f cm" % pad
        r = {"part": pname}
        if pname in plan.get("islands", []):
            r["match"] = "island"
        k = plan.get("ellipsoid", {}).get(pname)
        if k:
            c = [(a + b) / 2 for a, b in zip(lo, hi)]
            lo = [cc - (cc - a) * k for cc, a in zip(c, lo)]
            hi = [cc + (b - cc) * k for cc, b in zip(c, hi)]
            r["shape"] = "ellipsoid"
            how += ", ellipsoid x %.2f" % k
        r["box"] = [norm(lo, ref), norm(hi, ref)]
        r["roles"] = list(p["roles"])
        r["note"] = how
        regions.append(r)
    parts_left = [p["name"] for p in pj["parts"] if p["name"] not in plan["order"] and p["name"] != plan["default"]]
    if parts_left:
        raise SystemExit("%s: plan leaves %s without a region" % (name, parts_left))
    d = json.loads(json.dumps(tl.DEFAULTS))
    spec = {
        "character": name,
        "parts_json": os.path.relpath(tl.parts_json_path(name), tl.REPO),
        "tripo": dict(d["tripo"], suggested_prompt="%s. %s" % (pj.get("read", name).rstrip("."), PROMPT_STYLE)),
        "orient": d["orient"],
        "scale": d["scale"],
        "ref_box_cm": ref,
        "mesh": d["mesh"],
        "colour": dict(d["colour"], default_role=next(iter(pj["roles"]))),
        "parts": dict(d["parts"], default=plan["default"], regions=regions),
        "plan_note": plan.get("why", ""),
    }
    return spec


def dump(o, ind=0):
    """JSON with short lists and small dicts on one line (the manifest's style)."""
    pad = "  " * ind
    flat = json.dumps(o)
    if len(flat) + len(pad) <= 110 or not isinstance(o, (dict, list)):
        return flat
    if isinstance(o, list):
        return "[\n" + ",\n".join(pad + "  " + dump(v, ind + 1) for v in o) + "\n" + pad + "]"
    return "{\n" + ",\n".join(pad + "  " + json.dumps(k) + ": " + dump(v, ind + 1) for k, v in o.items()) + "\n" + pad + "}"


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    os.makedirs(tl.SPECS, exist_ok=True)
    for name in args or tl.CHARACTER_NAMES:
        path = os.path.join(tl.SPECS, name + ".json")
        if os.path.exists(path) and not force:
            print("[tripo] %s exists, left alone (--force rewrites it)" % os.path.relpath(path, tl.REPO))
            continue
        spec = derive(name)
        with open(path, "w") as f:
            f.write(dump(spec) + "\n")
        tl.load_spec(name, path)   # validates it
        print("[tripo] wrote %s (%d regions)" % (os.path.relpath(path, tl.REPO), len(spec["parts"]["regions"])))


main()
