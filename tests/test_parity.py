import hashlib
import json
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import mercurysi_core as mc  # noqa: E402
from attestation import (  # noqa: E402
    build_merkle_tree,
    canonicalize_json,
    parse_json_no_duplicates,
    verify_merkle_inclusion,
)
from gen_ui_catalog import validate_genui_payload, validate_safe_uri  # noqa: E402


def test_cross_runtime_vectors():
    vectors = json.loads(Path("tests/fixtures/golden_vectors.json").read_text(encoding="utf-8"))

    # 1. JCS Parity across both Python implementations
    for vec in vectors["jcs_vectors"]:
        actual_test = canonicalize_json(vec["input"])
        actual_core = mc.canonicalize_json(vec["input"])
        assert actual_test == vec["expected_jcs"], f"JCS mismatch (tests) [{vec['name']}]: {actual_test}"
        assert actual_core == vec["expected_jcs"], f"JCS mismatch (core) [{vec['name']}]: {actual_core}"

    # 2. Merkle Inclusion Parity & cross-check core vs tests roots
    for mvec in vectors["merkle_vectors"]:
        root_tests, proofs_tests = build_merkle_tree(mvec["leaves"])
        root_core, proofs_core = mc.build_merkle_tree(mvec["leaves"])
        assert len(root_tests) == 64
        assert root_core == root_tests, f"Merkle root drift in [{mvec['name']}]: core={root_core} tests={root_tests}"

        for idx, leaf in enumerate(mvec["leaves"]):
            assert verify_merkle_inclusion(leaf, proofs_tests[idx], root_tests)
            assert mc.verify_merkle_inclusion(leaf, proofs_core[idx], root_core)

        # Tampering fail-closed check
        if mvec["leaves"]:
            tampered_leaf = mvec["leaves"][0] + " "
            assert not verify_merkle_inclusion(tampered_leaf, proofs_tests[0], root_tests)
            assert not mc.verify_merkle_inclusion(tampered_leaf, proofs_core[0], root_core)

    # 3. Duplicate keys rejected
    for fn in (parse_json_no_duplicates, mc.parse_json_no_duplicates):
        try:
            fn('{"a":1,"a":2}')
            raise AssertionError("Duplicate JSON key should have raised ValueError")
        except ValueError:
            pass

    # 4. GenUI Guard & URI Safety Parity
    for gvec in vectors["genui_vectors"]:
        res = validate_genui_payload(gvec["input"])
        assert len(res.trusted_cards) == gvec["expected_trusted_count"], (
            f"GenUI trusted count mismatch for {gvec['name']}: {res}"
        )
        assert len(res.rejected_reasons) == gvec["expected_rejected_count"], (
            f"GenUI rejected count mismatch for {gvec['name']}: {res}"
        )

    for uvec in vectors.get("uri_safety_vectors", []):
        uri_res = validate_safe_uri(uvec["uri"])
        assert uri_res.valid is uvec["allowed"], (
            f"URI safety parity mismatch for {uvec['uri']}: got {uri_res}"
        )

    # 5. Ed25519 SPKI DER compatibility check (when cryptography is installed)
    try:
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

        priv = Ed25519PrivateKey.generate()
        pub_der_hex = priv.public_key().public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        ).hex()
        assert pub_der_hex.startswith("302a300506032b6570032100")
        assert len(pub_der_hex) == 88

        digest_hex = hashlib.sha256(b"storycore-l4-checkpoint").hexdigest()
        sig_hex = priv.sign(digest_hex.encode("utf-8")).hex()
        priv.public_key().verify(bytes.fromhex(sig_hex), digest_hex.encode("utf-8"))
    except ImportError:
        pass


if __name__ == "__main__":
    test_cross_runtime_vectors()
    print("ALL PARITY & CRYPTO CHECKS PASSED")
