import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

try:
    import custom_components  # the test harness's own package can shadow ours: add our folder to it
    if str(ROOT / "custom_components") not in list(custom_components.__path__):
        custom_components.__path__.append(str(ROOT / "custom_components"))
except ImportError:
    pass
