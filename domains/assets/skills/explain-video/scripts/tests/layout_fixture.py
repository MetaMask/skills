"""Stage the layout fixture the way an explainer project looks: with its own copy of kit/ and styles/."""

from __future__ import annotations

import atexit
import shutil
import tempfile
from pathlib import Path

SKILL = Path(__file__).resolve().parents[2]


def stage() -> Path:
    """Copy the fixture to a temporary directory, removed when the test run exits.

    kit/ and styles/ are copied in here rather than symlinked in the fixture, because the
    skill installer refuses a link that leaves scripts/.
    """
    root = Path(tempfile.mkdtemp(prefix="explain-video-layout-")).resolve()
    atexit.register(shutil.rmtree, root, ignore_errors=True)
    shutil.copytree(Path(__file__).resolve().parent / "fixtures" / "layout", root, dirs_exist_ok=True)
    for name in ["kit", "styles"]:
        shutil.copytree(SKILL / "assets" / name, root / name)
    return root
