"""Build from the repository root with the host Python and PyInstaller."""
import os
from pathlib import Path
import ss8812t
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "build" / "desktop"

ss8812t.check_image()
isp = HERE / "isp"
target = Path(os.environ.get("CARGO_TARGET_DIR", isp / "target")).resolve()
subprocess.run(["cargo", "build", "--locked", "--release", "--target-dir", str(target)],
               cwd=isp, check=True)
helper = target / "release" / ss8812t.PROGRAMMER
args = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean",
        "--name", "Motorcontrol Desktop", "--distpath", str(OUT),
        "--workpath", str(OUT / "work"), "--specpath", str(OUT / "spec"),
        "--windowed", "--onefile" if os.name == "nt" else "--onedir"]
if sys.platform == "darwin":
    import platform
    OUT.mkdir(parents=True, exist_ok=True)
    window = OUT / "libMotorcontrol.dylib"
    subprocess.run(["xcrun", "swiftc", "-swift-version", "5", "-target", f"{platform.machine()}-apple-macos12.0",
                    "-O", "-emit-library", str(HERE / "MacWindow.swift"), str(HERE / "Sidebar.swift"), "-o", str(window)], check=True)
    args += ["--add-binary", f"{window}{os.pathsep}."]
    args += ["--osx-bundle-identifier", "com.tscircuit.motorcontrol", "--icon", str(HERE / "icon.icns")]
elif os.name == "nt":
    args += ["--icon", str(HERE / "icon.ico")]
args += ["--add-binary", f"{helper}{os.pathsep}."]
for name in ["Cargo.toml", "Cargo.lock", "LICENSE", "src"]:
    args += ["--add-data", f"{isp / name}{os.pathsep}isp" + ("/src" if name == "src" else "")]
for source, dest in [(ROOT / "dist", "dist"), (HERE / "images", "images"), (HERE / "ui", "ui")]:
    args += ["--add-data", f"{source}{os.pathsep}{dest}"]
subprocess.run([*args, str(HERE / "motorcontrol.py")], check=True)
