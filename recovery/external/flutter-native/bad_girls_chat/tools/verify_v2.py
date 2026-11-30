#!/usr/bin/env python3
"""verify_v2.py — zero-stub physical disk verification for bad_girls_chat.

Checks (fail-closed; any failure exits 1):
  1. Physical manifest: every required source file exists on disk.
  2. Zero-stub audit: no UnimplementedError, no TODO/FIXME/placeholder markers.
  3. Story graph soundness: recursive cycle-safe DFS from each case entry
     proves full reachability and at least one terminal ending.
  4. Dart structural audit: entity classes, contracts, cubit states, and
     domain-isolation rules (presentation must not import drift/).
  5. Domain-separated Merkle rollup (0x00 leaf / 0x01 node) over all raw
     files — the attested manifest.
"""
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

REQUIRED_FILES = [
    "pubspec.yaml",
    "lib/main.dart",
    "lib/core/security/jcs_canonicalizer.dart",
    "lib/core/security/merkle_rollup.dart",
    "lib/core/security/ed25519_signer.dart",
    "lib/core/security/attestation_logger.dart",
    "lib/core/storage/storage_adapter_interface.dart",
    "lib/features/dialogue/domain/entities/case_entity.dart",
    "lib/features/dialogue/domain/entities/dialogue_node_entity.dart",
    "lib/features/dialogue/domain/entities/choice_entity.dart",
    "lib/features/dialogue/domain/entities/clue_entity.dart",
    "lib/features/dialogue/domain/contracts/dialogue_domain_contracts_v2.dart",
    "lib/features/dialogue/application/dialogue_engine.dart",
    "lib/features/dialogue/data/adapters/memory_storage_adapter.dart",
    "lib/features/dialogue/data/drift/drift_offline_storage.dart",
    "lib/features/dialogue/presentation/bloc/dialogue_cubit.dart",
    "lib/features/dialogue/presentation/screens/chat_screen.dart",
    "lib/features/dialogue/presentation/screens/choice_bar.dart",
    "lib/features/dialogue/presentation/screens/cases_screen.dart",
    "lib/features/narrative/services/local_llm_service.dart",
    "scripts/step-gate.sh",
    "scripts/verify-v2.sh",
    "assets/story/case_001.json",
    "assets/story/case_002.json",
]

STRUCTURAL_REQUIREMENTS = {
    "lib/features/dialogue/domain/entities/case_entity.dart": [
        r"class\s+CaseEntity\s+extends\s+Equatable",
        r"entryNodeId", r"orderIndex",
    ],
    "lib/features/dialogue/domain/entities/dialogue_node_entity.dart": [
        r"class\s+DialogueNodeEntity\s+extends\s+Equatable",
        r"List<ChoiceEntity>\s+choices", r"isTerminal",
    ],
    "lib/features/dialogue/domain/entities/choice_entity.dart": [
        r"class\s+ChoiceEntity\s+extends\s+Equatable",
        r"requiresClueIds", r"targetNodeId",
    ],
    "lib/features/dialogue/domain/entities/clue_entity.dart": [
        r"class\s+ClueEntity\s+extends\s+Equatable", r"isSealed",
    ],
    "lib/features/dialogue/domain/contracts/dialogue_domain_contracts_v2.dart": [
        r"abstract\s+class\s+StoryGraphRepository",
        r"abstract\s+class\s+ProgressRepository",
        r"abstract\s+class\s+AttestationLedgerRepository",
        r"GraphValidationReport",
    ],
    "lib/features/dialogue/application/dialogue_engine.dart": [
        r"class\s+DialogueEngine", r"void\s+dfs\(",
        r"applyChoice\(DialogueSession",
    ],
    "lib/features/dialogue/presentation/bloc/dialogue_cubit.dart": [
        r"sealed\s+class\s+DialogueState",
        r"class\s+NodePresented", r"class\s+TerminalReached",
        r"class\s+DialogueError", r"class\s+CasesLoaded",
    ],
    "lib/core/security/attestation_logger.dart": [
        r"enum\s+LiquidStage", r"L0_bootstrap", r"L5_sealed",
        r"_allowed\s*=", r"BLOCKED:\s+illegal\s+attestation\s+transition",
    ],
    "lib/core/security/jcs_canonicalizer.dart": [
        r"class\s+JcsCanonicalizer", r"canonicalize",
    ],
    "lib/core/security/merkle_rollup.dart": [
        r"class\s+MerkleRollup", r"0x00", r"0x01",
    ],
    "lib/features/narrative/services/local_llm_service.dart": [
        r"class\s+LocalLlmService", r"Isolate\.spawn",
        r"choiceResponseGbnf", r"formatChatML",
    ],
}

STUB_PATTERNS = [r"UnimplementedError", r"\bTODO\b", r"\bFIXME\b",
                 r"placeholder", r"lorem ipsum"]

failures = []
passes = []


def check(ok, label):
    (passes if ok else failures).append(label)
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}")
    return ok


def sha256(b):
    return hashlib.sha256(b).digest()


def merkle_root(paths):
    def leaf(p):
        with open(p, "rb") as f:
            return sha256(b"\x00" + f.read())
    level = [leaf(p) for p in sorted(paths)]
    if not level:
        return sha256(b"")
    while len(level) > 1:
        nxt = []
        for i in range(0, len(level), 2):
            left = level[i]
            right = level[i + 1] if i + 1 < len(level) else left
            nxt.append(sha256(b"\x01" + left + right))
        level = nxt
    return level[0]


def verify_manifest():
    print("== 1. PHYSICAL FILE MANIFEST ==")
    missing = [f for f in REQUIRED_FILES if not os.path.isfile(os.path.join(ROOT, f))]
    check(not missing, f"all {len(REQUIRED_FILES)} required files on disk" +
          (f" — MISSING: {missing}" if missing else ""))


def verify_zero_stub():
    print("== 2. ZERO-STUB AUDIT ==")
    hits = []
    for f in REQUIRED_FILES:
        if not f.endswith((".dart", ".sh")):
            continue
        p = os.path.join(ROOT, f)
        with open(p, encoding="utf-8") as fh:
            src = fh.read()
        for pat in STUB_PATTERNS:
            for m in re.finditer(pat, src, re.IGNORECASE):
                hits.append(f"{f}:{src[:m.start()].count(chr(10)) + 1} `{pat}`")
    check(not hits, "no stubs / TODOs / placeholders anywhere" +
          (f" — FOUND: {hits}" if hits else ""))


def verify_story_graphs():
    print("== 3. STORY GRAPH SOUNDNESS (recursive DFS) ==")
    for name in ("case_001", "case_002"):
        p = os.path.join(ROOT, f"assets/story/{name}.json")
        with open(p, encoding="utf-8") as fh:
            bundle = json.load(fh)
        case = bundle["case"]
        nodes = {n["id"]: n for n in bundle["nodes"]}
        clues = {c["id"] for c in bundle["clues"]}
        entry = case["entryNodeId"]
        visited, diagnostics, terminals = set(), [], 0

        def dfs(nid, stack):
            nonlocal terminals
            if nid in stack:
                diagnostics.append(f"CYCLE: {' -> '.join(stack)} -> {nid}")
                return
            if nid in visited:
                return
            node = nodes.get(nid)
            if node is None:
                diagnostics.append(f"DANGLING: {nid}")
                return
            visited.add(nid)
            if node.get("isTerminal"):
                terminals += 1
            for c in node.get("choices", []):
                dfs(c["targetNodeId"], stack + [nid])

        dfs(entry, [])
        unreachable = set(nodes) - visited
        dangling = [c["targetNodeId"] for n in nodes.values()
                    for c in n.get("choices", [])
                    if c["targetNodeId"] not in nodes]
        bad_clues = [cid for n in nodes.values()
                     for cid in n.get("grantsClueIds", []) if cid not in clues]
        bad_reqs = [cid for n in nodes.values() for c in n.get("choices", [])
                    for cid in c.get("requiresClueIds", []) if cid not in clues]
        ok = (not diagnostics and not unreachable and not dangling
              and not bad_clues and not bad_reqs and terminals >= 1)
        detail = (f"{name}: {len(nodes)} nodes, {terminals} terminal endings, "
                  f"{len(visited)} reachable from {entry}")
        if not ok:
            detail += f" — {diagnostics + sorted(unreachable) + dangling + bad_clues + bad_reqs}"
        check(ok, detail)


def verify_structure():
    print("== 4. DART STRUCTURAL + FFCA DOMAIN ISOLATION AUDIT ==")
    all_ok = True
    for rel, pats in STRUCTURAL_REQUIREMENTS.items():
        p = os.path.join(ROOT, rel)
        if not os.path.isfile(p):
            check(False, f"{rel}: file missing")
            all_ok = False
            continue
        with open(p, encoding="utf-8") as fh:
            src = fh.read()
        missing_pats = [pat for pat in pats if not re.search(pat, src)]
        ok = not missing_pats
        all_ok &= ok
        check(ok, f"{rel}: {len(pats) - len(missing_pats)}/{len(pats)} invariants" +
              (f" — MISSING: {missing_pats}" if missing_pats else ""))
    pres_dir = os.path.join(ROOT, "lib/features/dialogue/presentation")
    iso_hits = []
    for dirpath, _, files in os.walk(pres_dir):
        for fn in files:
            if fn.endswith(".dart"):
                fp = os.path.join(dirpath, fn)
                with open(fp, encoding="utf-8") as fh:
                    for i, line in enumerate(fh, 1):
                        if re.search(r"import\s+.*(drift/|\.g\.dart)", line):
                            iso_hits.append(f"{os.path.relpath(fp, ROOT)}:{i}")
    ok = not iso_hits
    all_ok &= ok
    check(ok, "FFCA isolation: presentation imports no drift/generated code" +
          (f" — VIOLATIONS: {iso_hits}" if iso_hits else ""))
    return all_ok


def verify_merkle():
    print("== 5. DOMAIN-SEPARATED MERKLE MANIFEST ==")
    paths = []
    for dirpath, dirnames, files in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in (".dart_tool", "build", ".git")]
        for fn in files:
            if fn.endswith((".dart", ".json", ".yaml", ".sh", ".py")):
                paths.append(os.path.join(dirpath, fn))
    root_hex = merkle_root(paths).hex()
    manifest = {"files": len(paths), "merkleRoot": root_hex}
    out = os.path.join(ROOT, "attestation_manifest.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
    check(True, f"Merkle root over {len(paths)} files: 0x{root_hex}")
    return root_hex


def main():
    print(f"verify_v2 :: physical disk audit of {ROOT}\n")
    verify_manifest()
    verify_zero_stub()
    verify_story_graphs()
    verify_structure()
    merkle_root_hex = verify_merkle()
    print()
    for f_ in failures:
        print(f"  FAIL  {f_}")
    print(f"\n{'-' * 56}")
    if failures:
        print(f"VERIFY RESULT: BLOCKED — {len(failures)} failure(s), "
              f"{len(passes)} pass(es).")
        return 1
    print(f"VERIFY RESULT: SOUND — {len(passes)} checks passed.")
    print(f"ATTESTED MERKLE ROOT: 0x{merkle_root_hex}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
