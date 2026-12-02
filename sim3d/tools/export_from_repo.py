#!/usr/bin/env python3
"""Export settings and seed data from the Python app of this repository into data/*.json.

Reads Python literals with the `ast` module only: it never imports the app and never opens a database.
Every value is written with the file and line it came from, so each number in the simulator can be traced.

    python3 tools/export_from_repo.py [path to a checkout; default: the repository this folder is in]
"""
import ast
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
REPO = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent      # sim3d/ sits in the repository root


def tree_of(rel: str) -> ast.Module:
    return ast.parse((REPO / rel).read_text(), filename=rel)


def assignments(rel: str) -> dict[str, ast.Assign | ast.AnnAssign]:
    """Top-level NAME = value statements of a file, by name."""
    found = {}
    for node in tree_of(rel).body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            found[node.targets[0].id] = node
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value is not None:
            found[node.target.id] = node
    return found


def literal(rel: str, name: str):
    node = assignments(rel)[name]
    return ast.literal_eval(node.value), f"{rel}:{node.lineno}"


def getenv_default(value: ast.expr):
    """The default inside int(os.getenv("X", "10")), float(...), os.getenv("X", "on") == "on", or a plain literal.
    Returns (found, value)."""
    if isinstance(value, ast.Constant):
        return True, value.value
    if isinstance(value, ast.Compare) and isinstance(value.left, ast.Call) and len(value.comparators) == 1:
        ok, default = getenv_default(value.left)
        if ok and isinstance(value.comparators[0], ast.Constant):
            return True, default == value.comparators[0].value
        return False, None
    if isinstance(value, ast.Call):
        func = value.func
        if isinstance(func, ast.Attribute) and func.attr == "getenv" and len(value.args) == 2 \
                and isinstance(value.args[1], ast.Constant):
            return True, value.args[1].value
        if isinstance(func, ast.Name) and func.id in ("int", "float") and len(value.args) == 1:
            ok, default = getenv_default(value.args[0])
            if ok:
                return True, {"int": int, "float": float}[func.id](default)
    return False, None


SKIP = {"DEFAULT_DATABASE_URL", "DATABASE_URL", "DEFAULT_JWT_SECRET", "JWT_SECRET", "DEMO_PASSWORD", "DB_SECRET_ARN",
        "METRICS_TOKEN", "EMAIL_FROM", "EMAIL_BACKEND", "EMAIL_REGION"}      # logins and addresses: not needed


def export_params() -> dict:
    out = {}
    for name, node in assignments("app/config.py").items():
        if name in SKIP or not name.isupper():
            continue
        ok, value = getenv_default(node.value)
        if ok and isinstance(value, (int, float, bool, str)):
            out[name] = {"value": value, "source": f"app/config.py:{node.lineno}"}
    bins, src = literal("app/modules/serviceability/service.py", "BIN_CAPACITY")
    out["BIN_CAPACITY"] = {"value": bins, "source": src}
    for name in ("BASE_DEMAND", "DEFAULT_DEMAND", "WEEKEND_FACTOR", "FESTIVAL_FACTOR", "FESTIVAL_DAYS_AGO"):
        value, src = literal("scripts/generate_sales.py", name)
        out["SALES_" + name] = {"value": value, "source": src}
    share, src = literal("app/demo_supply.py", "FARM_SHARE_OF_PRICE")
    out["FARM_SHARE_OF_PRICE"] = {"value": share, "source": src}
    return out


def export_catalogue() -> dict:
    skus, sku_src = literal("app/seed.py", "SKUS")
    cases, case_src = literal("app/seed.py", "CASE_SIZES")
    produce, produce_src = literal("app/seed.py", "PRODUCE")
    lots, lots_src = literal("app/demo_supply.py", "LOTS")
    groceries = [{"name": n, "category": c, "storage": s, "shelf_life_days": d, "price": p, "case_size": cases.get(n, 1)}
                 for n, c, s, d, p in skus]
    items = []
    for name, family, storage, shelf, units in produce:
        kg, rejected, grade, age = lots[name]
        items.append({"name": name, "family": family, "storage": storage, "shelf_life_days": shelf,
                      "units": [{"label": label, "grams": grams, "price": price} for label, grams, price in units],
                      "demo_lot": {"kg": kg, "rejected_kg": rejected, "grade": grade, "days_since_harvest": age}})
    return {"groceries": {"value": groceries, "source": sku_src, "case_source": case_src},
            "produce": {"value": items, "source": produce_src, "lot_source": lots_src}}


def export_region() -> dict:
    cities, city_src = literal("app/seed.py", "CITIES")
    hubs, hub_src = literal("app/seed.py", "BHILAI_HUBS")
    farms, farm_src = literal("app/demo_supply.py", "FARMS")
    clusters, cluster_src = literal("scripts/generate_demand.py", "BHILAI_CLUSTERS")
    rel = "mobile/src/features/location/presetAreas.ts"
    text = (REPO / rel).read_text()
    block = text[text.index("bhilai: ["):text.index("bangalore: [")]
    places = [{"name": m[0], "lat": float(m[1]), "lng": float(m[2])}
              for m in re.findall(r"name: '([^']+)', lat: ([\d.]+), lng: ([\d.]+)", block)]
    bhilai = next(c for c in cities if c[0] == "bhilai")
    return {
        "city_bhilai": {"value": {"slug": bhilai[0], "name": bhilai[1], "tier": bhilai[2], "lat": bhilai[3],
                                  "lng": bhilai[4], "radius_km": bhilai[5], "hub_radius_km": bhilai[6]},
                        "source": city_src},
        "hubs": {"value": [{"name": n, "lat": lat, "lng": lng} for n, lat, lng in hubs], "source": hub_src},
        "demo_farms": {"value": [{"name": n, "lat": lat, "lng": lng} for n, lat, lng in farms["bhilai"]],
                       "source": farm_src},
        "demand_clusters": {"value": clusters, "source": cluster_src},
        "preset_places": {"value": places, "source": f"{rel}:13-22"},
    }


def main() -> None:
    commit = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"], capture_output=True,
                            text=True).stdout.strip()
    meta = {"repository": "CSL559_CSD_Group_Project", "commit": commit}
    (HERE / "data").mkdir(exist_ok=True)
    for name, data in (("params", export_params()), ("catalogue", export_catalogue()),
                       ("seed_region", export_region())):
        path = HERE / "data" / f"{name}.json"
        path.write_text(json.dumps({"_meta": meta, **data}, indent=1, sort_keys=True) + "\n")
        print(f"wrote {path.relative_to(HERE)} ({len(data)} entries)")


if __name__ == "__main__":
    main()
