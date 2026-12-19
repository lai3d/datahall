"""Decode and check the optional back-end fabric plan shared by USD validation and Unity conversion."""

PLANE_API = "DataHallFabricPlaneAPI"
# Catalog id of each network's switch rack and the switches it holds. Files written before
# Spectrum-X existed carry no network and mean Quantum-X800 InfiniBand.
SWITCH_RACKS = {"x800": {"gb300": ("ib", 2), "vr200": ("ib", 2)},
                "spectrumx": {"gb300": ("sx", 4), "vr200": ("sx6", 8)}}


def _get(prim, field):
    attr = prim.GetAttribute("dchall:" + field)
    value = attr.Get() if attr else None
    if value is None:
        raise ValueError(f"{prim.GetPath()}: missing dchall:{field}")
    return value


def _rows(prim, *fields):
    arrays = [_get(prim, field) for field in fields]
    if len({len(a) for a in arrays}) != 1:
        raise ValueError(f"{prim.GetPath()}: mismatched array lengths for {', '.join(fields)}")
    return zip(*arrays)


def read_fabric(hall, equipment):
    """Return layout.json fabric data or None for a hall without a snapshot.

    equipment maps the accepted equipment names to their Catalog ids. Never
    publish a partial plan with dangling indices after an external edit.
    """
    scope = hall.GetChild("Fabric")
    if not scope and not any(a.GetName().startswith("dchall:fabric") for a in hall.GetAuthoredAttributes()):
        return None
    if not scope or not scope.GetChildren():
        raise ValueError("missing Fabric planes")
    attr = hall.GetAttribute("dchall:fabricNetwork")
    network = attr.Get() if attr and attr.HasAuthoredValue() else "x800"
    if network not in SWITCH_RACKS:
        raise ValueError("invalid fabric network")
    ratio = _get(hall, "fabricOversubscription")
    rails = _get(hall, "fabricRailOptimized")
    beyond, unplaced = _get(hall, "fabricBeyond"), _get(hall, "fabricUnplaced")
    cables = [{"id": k, "count": n} for k, n in _rows(hall, "fabricCableClasses", "fabricCableCounts")]
    if ratio not in (1, 2, 3) or not isinstance(rails, bool):
        raise ValueError("invalid fabric options")
    if min(beyond, unplaced) < 0 or any(not c["id"] or c["count"] < 0 for c in cables):
        raise ValueError("invalid cable class or count")
    if len({c["id"] for c in cables}) != len(cables):
        raise ValueError("duplicate cable class")

    planes, seen, occupied = [], set(), set()
    total = missing = 0
    for p in scope.GetChildren():
        if not p.HasAPI(PLANE_API):
            raise ValueError(f"{p.GetPath()}: missing {PLANE_API}")
        kind, number = _get(p, "rackType"), _get(p, "planeNumber")
        if not kind or number < 1 or (kind, number) in seen:
            raise ValueError(f"{p.GetPath()}: invalid or duplicate plane")
        if kind not in SWITCH_RACKS[network]:
            raise ValueError(f"{p.GetPath()}: unsupported rack type for {network}")
        switch_rack, per_rack = SWITCH_RACKS[network][kind]
        seen.add((kind, number))
        switches, access, trunks = [], [], []
        roles = {"leaf": 0, "spine": 0, "core": 0}
        for role, n, rack, slot in _rows(p, "switchRoles", "switchNumbers", "switchRacks", "switchSlots"):
            if role not in roles or n != roles[role] + 1:
                raise ValueError(f"{p.GetPath()}: invalid switch role or number")
            roles[role] = n
            if rack:
                if equipment.get(rack) != switch_rack or not 1 <= slot <= per_rack or (rack, slot) in occupied:
                    raise ValueError(f"{p.GetPath()}: invalid or duplicate switch slot {rack}/{slot}")
                occupied.add((rack, slot))
            elif slot != 0:
                raise ValueError(f"{p.GetPath()}: unplaced switch must have slot zero")
            switches.append({"role": role, "number": n, "rack": rack, "slot": slot})

        def switch(i):
            if not 0 <= i < len(switches):
                raise ValueError(f"{p.GetPath()}: invalid switch index {i}")
            return switches[i]

        for rack, (leaf, count) in _rows(p, "accessRacks", "accessLinks"):
            target = switch(leaf)
            if equipment.get(rack) != kind or target["role"] != "leaf" or count < 1:
                raise ValueError(f"{p.GetPath()}: invalid access link from {rack}")
            access.append({"rack": rack, "leaf": leaf, "count": count})
            total += count
            if not target["rack"]:
                missing += count
        if not access:
            raise ValueError(f"{p.GetPath()}: no access links")
        for lower, upper, count in _get(p, "trunkLinks"):
            a, b = switch(lower), switch(upper)
            if (a["role"], b["role"]) not in (("leaf", "spine"), ("spine", "core")) or count < 1:
                raise ValueError(f"{p.GetPath()}: invalid trunk")
            trunks.append({"from": lower, "to": upper, "count": count})
            total += count
            if not a["rack"] or not b["rack"]:
                missing += count
        planes.append({"type": kind, "number": number, "switches": switches, "access": access, "trunks": trunks})

    if missing != unplaced or total - missing != beyond + sum(c["count"] for c in cables):
        raise ValueError("fabric cable counts disagree with the planned links")
    return {"network": network, "oversubscription": ratio, "railOptimized": rails, "cables": cables,
            "beyond": beyond, "unplaced": unplaced, "planes": planes}
