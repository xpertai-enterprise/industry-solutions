#!/usr/bin/env python3
"""Convert a two-line UTF-16 dynamic BOM report to the proposed v2 import package.

This is an offline converter, not a plugin importer or a publication operation.
Source identifiers remain in the explicitly selected output directory only.
"""
import argparse
import hashlib
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def digest(value):
    return hashlib.sha256(value).hexdigest()


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def jsonl(path, items):
    with path.open("w", encoding="utf-8") as stream:
        for item in items:
            stream.write(json.dumps(item, ensure_ascii=False, separators=(",", ":")) + "\n")


def load_report(source, profile):
    raw = source.read_bytes()
    if not raw.startswith(b"\xff\xfe"):
        raise ValueError("Expected UTF-16LE BOM; do not infer format from the XLS extension")
    text = raw[2:].decode("utf-16le")
    lines = text.splitlines(keepends=True)
    headers = profile["headers"]
    for segment, line_number in (("main", 4), ("tail", 5)):
        actual = [v.strip() for v in lines[line_number - 1].rstrip("\r\n").split("\t")]
        if actual != headers[segment]:
            raise ValueError(f"Unexpected {segment} header: update the versioned profile explicitly")
    if len(lines) < 8 or (len(lines) - 6) % 2:
        raise ValueError("Incomplete two-line record")
    records = []
    for offset in range(6, len(lines), 2):
        parts = [lines[offset + n].rstrip("\r\n").split("\t") for n in (0, 1)]
        if len(parts[0]) != 127 or not 1 <= len(parts[1]) <= 18:
            raise ValueError(f"Unexpected column count at physical line {offset + 1}")
        records.append({"recordId": f"r{len(records) + 1:06}", "lineNumbers": [offset + 1, offset + 2],
                        "main": parts[0], "tail": parts[1], "rawLines": lines[offset:offset + 2]})
    return raw, lines[:6], records


def field_values(record, definitions):
    result = {}
    consumed = set()
    for field in definitions:
        values = []
        for column in field["sourceColumns"]:
            cells = record[field["segment"]]
            value = cells[column - 1].strip() if len(cells) >= column else ""
            values.append(value)
            consumed.add((field["segment"], column))
        result[field["key"]] = values if field["cardinality"] == "fragments" else (values[0] or None)
    for segment in ("main", "tail"):
        for column, value in enumerate(record[segment], 1):
            if value.strip() and (segment, column) not in consumed:
                raise ValueError(f"Unmapped nonempty cell: {record['recordId']} {segment} {column}")
    return result


def feature_value(raw, definition):
    if raw is None:
        return {"state": "missing", "value": None}
    if definition["valueType"] == "number":
        exact = Decimal(raw)
        if not exact.is_finite():
            raise ValueError("Nonfinite numeric feature")
        return {"state": "observed", "value": float(exact), "exactDecimal": str(exact), "rawValue": raw}
    return {"state": "observed", "value": raw}


def convert(source, output, profile_path):
    profile = json.loads(profile_path.read_text(encoding="utf-8"))
    raw, preamble, records = load_report(source, profile)
    definitions = profile["fields"]
    for record in records:
        record["values"] = field_values(record, definitions)
    # Context identity is an observed order configuration, never an allowed configuration rule.
    contexts = {}
    configurations = []
    nodes = []
    stack = {}
    last_context = None
    materials = {}
    root_fields = [f for f in definitions if f["kind"] == "engineering_feature"]
    for record in records:
        cells = [v.strip() for v in record["main"]]
        context = tuple(cells[i - 1] for i in (2, 24, 27, 28, 29))
        if context not in contexts:
            config_id = f"cfg{len(contexts) + 1:04}"
            contexts[context] = config_id
            configurations.append({"id": config_id, "kind": "observed_configuration", "rootNodeKey": f"{config_id}:root",
                "sourceIdentity": dict(zip(("rootMaterial", "plant", "salesOrder", "salesOrderItem", "workOrder"), context)),
                "sourceRecordIds": [], "rootFeatureValues": {}, "defaultConfiguration": False})
        config_id = contexts[context]
        config = configurations[int(config_id[3:]) - 1]
        config["sourceRecordIds"].append(record["recordId"])
        record["configurationId"] = config_id
        if context != last_context:
            stack = {}
            last_context = context
        level = int(cells[3])
        if level < 1:
            raise ValueError("Unexpected root row in a component report")
        parent = (config["rootNodeKey"], cells[1]) if level == 1 else stack.get(level - 1)
        if not parent or parent[1] != cells[10]:
            raise ValueError(f"Cannot resolve parent at {record['recordId']}")
        node_key = f"{config_id}:{record['recordId']}"
        quantity = Decimal(cells[21])
        if not quantity.is_finite():
            raise ValueError(f"Invalid quantity at {record['recordId']}")
        nodes.append({"nodeKey": node_key, "parentNodeKey": parent[0], "configurationId": config_id,
            "sourceRecordId": record["recordId"], "level": level, "materialNumber": cells[19],
            "parentMaterialNumber": cells[10], "description": cells[20], "bomItem": cells[18],
            "route": cells[5], "path": cells[6], "quantityDecimal": str(quantity), "unit": cells[22],
            "quantityState": "zero_source_quantity" if quantity == 0 else "negative_source_quantity" if quantity < 0 else "positive",
            "sourceAttributesRef": record["recordId"], "featureValues": {"component_specification_text": cells[20]},
            "parentFeatureValues": {"parent_specification_text": cells[13]},
            "nodeType": "material", "componentRole": None, "engineeringClass": None})
        stack = {k: v for k, v in stack.items() if k < level}
        stack[level] = (node_key, cells[19])
        mat_key = (cells[19], cells[23])
        material = materials.setdefault(mat_key, {"materialNumber": cells[19], "plant": cells[23],
            "descriptions": set(), "sourceMaterialTypes": set(), "occurrenceNodeKeys": []})
        material["descriptions"].add(cells[20])
        material["sourceMaterialTypes"].add(cells[29])
        material["occurrenceNodeKeys"].append(node_key)
    parent_keys = {node["parentNodeKey"] for node in nodes}
    for node in nodes:
        if node["nodeKey"] in parent_keys:
            node["nodeType"] = "assembly"
    by_record = {r["recordId"]: r for r in records}
    for config in configurations:
        for field in root_fields:
            values = {by_record[r]["values"][field["key"]] for r in config["sourceRecordIds"]} - {None}
            if len(values) > 1:
                raise ValueError(f"Conflicting root values in {config['id']}: {field['key']}")
            value = feature_value(next(iter(values), None), field)
            value["sourceFieldKey"] = field["key"]
            value["evidenceSelection"] = "nonempty_cells_in_configuration" if values else "all_missing_cells_in_configuration"
            config["rootFeatureValues"][field["featureKey"]] = value
    feature_definitions = []
    for field in definitions:
        if field["kind"] not in ("engineering_feature", "description_feature"):
            continue
        observed = Counter(r["values"][field["key"]] for r in records if r["values"][field["key"]] is not None)
        feature_definitions.append({"key": field["featureKey"], "name": field["label"], "valueType": field["valueType"],
            "unit": field.get("unit"), "ownerKind": field["ownerKind"], "categoryKey": field["categoryKey"],
            "sourceFieldKey": field["key"], "required": False, "allowedValuesMode": "unconstrained",
            "observedValues": [{"value": value, "occurrenceCount": count} for value, count in sorted(observed.items())],
            "sourceAuthority": "observed_export", "semanticStatus": "source_defined"})
    field_stats = []
    for field in definitions:
        values = [r["values"][field["key"]] for r in records]
        nonempty = [v for v in values if (any(v) if isinstance(v, list) else v is not None)]
        field_stats.append({"key": field["key"], "label": field["label"], "kind": field["kind"],
            "nonemptyRecords": len(nonempty), "missingRecords": len(records) - len(nonempty),
            "distinctNonempty": len({json.dumps(v, ensure_ascii=False) for v in nonempty})})
    feature_stats = [f for f in field_stats if f["kind"] == "engineering_feature"]
    counts = {"sourceBytes": len(raw), "physicalLines": len(preamble) + len(records) * 2,
        "records": len(records), "sourceFields": len(definitions), "explicitEngineeringFeatures": len(root_fields),
        "descriptionFeatures": 2, "featureDefinitions": len(feature_definitions),
        "allMissingEngineeringFeatures": sum(f["nonemptyRecords"] == 0 for f in feature_stats),
        "engineeringNonemptyCells": sum(f["nonemptyRecords"] for f in feature_stats),
        "engineeringMissingCells": sum(f["missingRecords"] for f in feature_stats),
        "sourceNonemptyCells": sum(bool(v.strip()) for r in records for seg in ("main", "tail") for v in r[seg]),
        "configurations": len(configurations), "rootMaterials": len({c[0] for c in contexts}),
        "componentMaterials": len(materials), "nodes": len(nodes), "configurationRoots": len(configurations),
        "maxLevel": max(n["level"] for n in nodes), "parentResolutionErrors": 0,
        "unmappedNonemptyCells": 0, "activeSelectionRules": 0,
        "zeroQuantityNodes": sum(Decimal(n["quantityDecimal"]) == 0 for n in nodes),
        "negativeQuantityNodes": sum(Decimal(n["quantityDecimal"]) < 0 for n in nodes)}
    output.mkdir(parents=True, exist_ok=True)
    names = ["source-envelope.json", "source-records.jsonl", "field-definitions.json", "feature-definitions.json",
             "configurations.json", "nodes.jsonl", "material-references.json", "coverage.json", "mapping-profile.json"]
    dump(output / names[0], {"sourceFileName": source.name, "sha256": digest(raw), "encoding": "utf-16le",
                            "bomHex": "fffe", "preambleLines": preamble})
    jsonl(output / names[1], records)
    dump(output / names[2], definitions)
    dump(output / names[3], feature_definitions)
    dump(output / names[4], configurations)
    jsonl(output / names[5], nodes)
    material_list = [{**m, "descriptions": sorted(m["descriptions"]), "sourceMaterialTypes": sorted(m["sourceMaterialTypes"])} for m in materials.values()]
    dump(output / names[6], material_list)
    dump(output / names[7], {"stage": "offline_conversion", "pluginImportVerified": False, "counts": counts,
        "fields": field_stats, "pending": ["v2_plugin_importer", "engineering_class_and_role_review",
        "description_structured_extraction_review", "published_ui_export_roundtrip"]})
    dump(output / names[8], profile)
    manifest = {"format": "super-bom-import-package", "schemaVersion": 3, "status": "converted_not_imported",
        "profileId": profile["profileId"], "sourceSha256": digest(raw), "counts": counts,
        "target": {"kind": "super_bom_family", "familyCode": source.stem, "mode": "new_draft_with_observed_configurations"},
        "files": [{"path": name, "sha256": digest((output / name).read_bytes()), "bytes": (output / name).stat().st_size} for name in names]}
    dump(output / "manifest.json", manifest)
    archive = output / f"{source.stem}.super-bom-v2.sbom.zip"
    with ZipFile(archive, "w", compression=ZIP_DEFLATED) as stream:
        for name in ["manifest.json", *names]:
            info = ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            stream.writestr(info, (output / name).read_bytes())
    print(json.dumps({"counts": counts, "archive": str(archive), "status": manifest["status"]}, ensure_ascii=False))
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--profile", type=Path, default=Path(__file__).with_name("dynamic-bom-profile-v1.json"))
    args = parser.parse_args()
    convert(args.source, args.output, args.profile)
