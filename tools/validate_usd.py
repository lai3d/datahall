#!/usr/bin/env python3
"""Validate an exported data hall USD file against the dchall codeless schemas.

Usage: pip install usd-core && python tools/validate_usd.py samples/datahall.usda

The schema plugin in schema/ is registered automatically. Checks fall into
three groups:
  - stage conventions: Z up, meters, defaultPrim /DataHall
  - schema conformance: every dchall: property is defined by an applied API
    schema, authored with the schema's type, and token values are allowed
  - data hall semantics: grid positions, value ranges, topology targets
"""
import os
import re
import sys

from pxr import Plug, Sdf, Usd, UsdGeom

from fabric_snapshot import PLANE_API, read_fabric

SCHEMA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "schema")
HALL_API = "DataHallAPI"
EQUIPMENT_API = "DataHallEquipmentAPI"
LIQUID_API = "LiquidCooledAPI"
OUR_APIS = (HALL_API, EQUIPMENT_API, LIQUID_API, PLANE_API)
NAMESPACE = "dchall:"

# Attributes that must be authored explicitly: the schema defaults are meaningless for them
REQUIRED = {
    HALL_API: ("dchall:utilityMw", "dchall:gridColumns", "dchall:gridRows",
               "dchall:cellWidthM", "dchall:cellDepthM"),
    EQUIPMENT_API: ("dchall:category", "dchall:heightM", "dchall:gridColumn", "dchall:gridRow"),
    LIQUID_API: ("dchall:liquidFraction",),
}
NON_NEGATIVE = ("dchall:powerKw", "dchall:gpuCount", "dchall:liquidCoolingKw", "dchall:airCoolingKw",
                "dchall:overheadKw", "dchall:distributionKw", "dchall:fabricPorts", "dchall:capexMusd")
# Topology relationship → capability the target equipment must have
TOPOLOGY = {
    "dchall:powerFeed": "dchall:distributionKw",
    "dchall:coolantSource": "dchall:liquidCoolingKw",
}
PRIM_NAME = re.compile(r"^R(\d{2})_C(\d{2})$")


def register_schemas():
    Plug.Registry().RegisterPlugins(os.path.abspath(SCHEMA_DIR))
    reg = Usd.SchemaRegistry()
    missing = [n for n in OUR_APIS if not reg.FindAppliedAPIPrimDefinition(n)]
    if missing:
        raise RuntimeError(f"schema plugin in {SCHEMA_DIR} did not register {', '.join(missing)}")


def catalog_id(prim):
    listop = prim.GetMetadata("references")
    items = listop.ApplyOperations([]) if listop else []
    for ref in items:
        m = re.match(r"^/DataHall/Catalog/(\w+)$", str(ref.primPath))
        if not ref.assetPath and m:
            return m.group(1)
    return None


def validate(path):
    """Return (errors, summary). summary is None when the hall itself is unusable."""
    register_schemas()
    stage = Usd.Stage.Open(path)
    errors = []
    if UsdGeom.GetStageUpAxis(stage) != UsdGeom.Tokens.z:
        errors.append("upAxis must be Z")
    if UsdGeom.GetStageMetersPerUnit(stage) != 1.0:
        errors.append("metersPerUnit must be 1")
    hall = stage.GetDefaultPrim()
    if not hall or hall.GetName() != "DataHall":
        errors.append("defaultPrim must be /DataHall")
        return errors, None
    if not hall.HasAPI(HALL_API):
        errors.append(f"{hall.GetPath()}: missing {HALL_API} (files exported before schema 0.2 need re-export)")
        return errors, None
    check_schema_conformance(hall, errors)

    equipment = stage.GetPrimAtPath("/DataHall/Equipment")
    kids = list(equipment.GetChildren()) if equipment else []
    grid = (hall.GetAttribute("dchall:gridColumns").Get(), hall.GetAttribute("dchall:gridRows").Get())
    occupied = {}
    for p in kids:
        if not p.IsInstance():
            errors.append(f"{p.GetPath()}: not instanceable")
        if not p.HasAPI(EQUIPMENT_API):
            errors.append(f"{p.GetPath()}: missing {EQUIPMENT_API}")
            continue
        check_schema_conformance(p, errors)
        check_equipment(p, grid, occupied, errors)

    placed = [p for p in kids if p.HasAPI(EQUIPMENT_API)]
    fabric = hall.GetChild("Fabric")
    if fabric:
        for plane in fabric.GetChildren():
            check_schema_conformance(plane, errors)
    try:
        read_fabric(hall, {p.GetName(): catalog_id(p) for p in placed})
    except ValueError as exc:
        errors.append(f"/DataHall/Fabric: {exc}")
    total = lambda n: sum(p.GetAttribute(n).Get() or 0 for p in placed)
    summary = {
        "equipment": len(kids),
        "it_load_kw": total("dchall:powerKw"),
        "gpus": total("dchall:gpuCount"),
        "bbox": UsdGeom.BBoxCache(Usd.TimeCode.Default(), ["default"]).ComputeWorldBound(hall).ComputeAlignedRange(),
    }
    return errors, summary


def check_schema_conformance(prim, errors):
    """Every authored dchall: property must be defined by an applied schema and match its definition."""
    where = prim.GetPath()
    defn = prim.GetPrimDefinition()
    for prop in prim.GetAuthoredProperties():
        name = prop.GetName()
        if not name.startswith(NAMESPACE):
            continue
        pdef = defn.GetPropertyDefinition(name)
        if not pdef:
            errors.append(f"{where}: {name} is not defined by any applied schema")
            continue
        # UsdAttribute.GetTypeName() returns the type defined by the schema; only the spec reveals a wrongly authored type
        for spec in prop.GetPropertyStack(Usd.TimeCode.Default()):
            if isinstance(spec, Sdf.AttributeSpec) != pdef.IsAttribute():
                errors.append(f"{where}: {name} authored as the wrong property kind ({spec.path})")
            elif pdef.IsAttribute():
                want = defn.GetAttributeDefinition(name).GetTypeName()
                if spec.typeName != want:
                    errors.append(f"{where}: {name} authored as {spec.typeName}, schema says {want} ({spec.path})")
            if spec.custom:
                errors.append(f"{where}: {name} is a schema property and must not be authored custom ({spec.path})")
    for api, names in REQUIRED.items():
        if prim.HasAPI(api):
            for name in names:
                if not prim.GetAttribute(name).HasAuthoredValue():
                    errors.append(f"{where}: {api} requires an authored {name}")
    for name in defn.GetPropertyNames():
        attr_def = defn.GetAttributeDefinition(name)
        allowed = attr_def.GetMetadata("allowedTokens") if attr_def else None
        if allowed:
            value = prim.GetAttribute(name).Get()
            # Optional tokens can be absent (e.g. a hall with no fabric plan).
            # REQUIRED above checks the fields that must be authored.
            if value is not None and value not in allowed:
                errors.append(f"{where}: {name} = {value!r} is not one of {list(allowed)}")


def valid_width(width, type_id):
    return type(width) is int and (width == 1 or (width == 2 and type_id == "helios"))


def check_equipment(p, grid, occupied, errors):
    where = p.GetPath()
    val = lambda n: p.GetAttribute(n).Get()
    col, row = val("dchall:gridColumn"), val("dchall:gridRow")
    cols, rows = grid
    width = val("dchall:widthCells")
    if not valid_width(width, catalog_id(p)):
        errors.append(f"{where}: invalid dchall:widthCells {width!r}")
        width = 1
    if not (0 <= col and col + width <= cols and 0 <= row < rows):
        errors.append(f"{where}: grid column {col}, row {row} is outside {cols} x {rows}")
    for x in range(col, col + width):
        if (x, row) in occupied:
            errors.append(f"{where}: grid column {x}, row {row} is already used by {occupied[(x, row)]}")
        occupied[(x, row)] = where
    m = PRIM_NAME.match(p.GetName())
    if not m or (int(m.group(1)) - 1, int(m.group(2)) - 1) != (row, col):
        errors.append(f"{where}: name must be R{row + 1:02d}_C{col + 1:02d} for its grid position")

    for name in NON_NEGATIVE:
        if val(name) < 0:
            errors.append(f"{where}: {name} must be >= 0, got {val(name)}")
    phase = val("dchall:phase")
    if not (isinstance(phase, int) and phase >= 1):
        errors.append(f"{where}: dchall:phase must be an integer >= 1, got {phase!r}")
    if val("dchall:heightM") <= 0:
        errors.append(f"{where}: dchall:heightM must be > 0")
    if p.HasAPI(LIQUID_API):
        frac = val("dchall:liquidFraction")
        if not 0 < frac <= 1:
            errors.append(f"{where}: dchall:liquidFraction must be in (0, 1], got {frac}")

    stage = p.GetStage()
    for rel_name, capability in TOPOLOGY.items():
        rel = p.GetRelationship(rel_name)
        targets = rel.GetTargets() if rel else []
        if len(targets) > 1:
            errors.append(f"{where}: {rel_name} has {len(targets)} targets, at most one allowed")
        for t in targets:
            target = stage.GetPrimAtPath(t)
            if not target:
                errors.append(f"{where}: {rel_name} -> missing {t}")
            elif not target.HasAPI(EQUIPMENT_API) or target.GetAttribute(capability).Get() <= 0:
                errors.append(f"{where}: {rel_name} -> {t}, which has no {capability}")


def main(path):
    errors, summary = validate(path)
    if summary:
        print("equipment={equipment} it_load_kw={it_load_kw:.0f} gpus={gpus} bbox={bbox}".format(**summary))
    for e in errors:
        print("ERROR", e)
    print("OK" if not errors else f"{len(errors)} error(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "samples/datahall.usda"))
