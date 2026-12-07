#!/usr/bin/env python3
"""Builds the guest images of the three labs -- no Docker needed.

    scripts/build-images.py [sqlite] [flask] [postgresql]     (default: all)

  images/sqlite/rootfs.cpio.gz   BusyBox + the sqlite3 shell + nano, unpacked
                                 from Alpine Linux x86 packages (no Python)
  images/sqlite/9p/              9p: only /mnt/host (upload, folder sync)
  images/flask/rootfs.cpio.gz    Python Lab's image (Python 3 + stdlib + the
                                 Flask import hook) plus the sqlite3 shell and
                                 this lab's files
  images/flask/9p/               9p: /mnt/host and /opt/py/flask.zip (copied
                                 from Python Lab's 9p tree)
  images/postgresql/rootfs.cpio.gz   BusyBox + PostgreSQL 17 (server, psql,
                                 contrib) + nano, and a database cluster with
                                 the madang database in /var/lib/postgresql/data
  images/postgresql/9p/          9p: only /mnt/host
  downloads/*.zip                the example folders, to open in VS Code

The PostgreSQL cluster has to be made by initdb on the same x86 binaries, so
it is made in the guest itself: the image is built once without it, booted in
v86 under Node.js (scripts/make-pgdata.mjs: initdb, madang.sql), and the
cluster's tar is cached as .cache/pgdata-<hash of its inputs>.tar and put into
the final image.  Delete that file to make a new cluster.

Alpine packages (ALPINE_VERSION, default 3.24, main/x86): the APKINDEX
signature is checked with the keys in scripts/alpine-keys/ (openssl), and
each package against the checksums in the index.  Packages are only unpacked,
never run: /init creates the BusyBox applet links at boot.  Downloads are
cached in .cache/.

The Flask image starts from Python Lab (PYTHON_LAB, default ../Python_lab):
its images/rootfs.cpio.gz and the flask.zip of its images/9p.  The student's
home and every file under rootfs/common and rootfs/flask replace what is
there; everything else (Python, the standard library, _lab_flask.py) is kept
as Python Lab built it.  Without Python Lab the current images/flask files are
used as the base, so overlay changes can still be rebuilt.

Same inputs, same output: files keep their own mtimes, generated entries get
the newest mtime of the inputs.
"""
import base64
import gzip
import hashlib
import io
import os
import re
import shutil
import sqlite3
import stat
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
import zlib
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
ALPINE = os.environ.get("ALPINE_VERSION", "3.24")
MIRROR = "https://dl-cdn.alpinelinux.org/alpine"
ARCH = "x86"
CACHE = REPO / ".cache" / f"alpine-v{ALPINE}-{ARCH}"
KEYS = REPO / "scripts" / "alpine-keys"
PYTHON_LAB = Path(os.environ.get("PYTHON_LAB", REPO.parent / "Python_lab"))

# The SQLite image: a shell, the sqlite3 command-line shell and an editor.
SQLITE_PACKAGES = ["musl", "busybox", "sqlite", "nano", "ncurses-terminfo-base"]
# The PostgreSQL image: the server, psql and the contrib extensions (tablefunc, pageinspect ...)
PG_VERSION = "17"
POSTGRES_PACKAGES = ["musl", "busybox", "nano", "ncurses-terminfo-base",
                     f"postgresql{PG_VERSION}", f"postgresql{PG_VERSION}-client",
                     f"postgresql{PG_VERSION}-contrib"]
PGDATA = "var/lib/postgresql/data"
# Flask apps (under /home/student) on the bookstore database: {folder: shares madang_web's CSS}
FLASK_DB_APPS = {"madang_web": False, "search_app": True, "crud_app": True,
                 "rest_api": False, "login_app": True, "shop_app": True,
                 "secure_app": True}
# Never needed in a guest that only runs a terminal
PRUNE = ["usr/share/man", "usr/share/doc", "usr/share/info", "usr/include",
         "lib/apk", "etc/apk", "var/cache/apk"]
# chmod 755 (also anything executable on disk)
EXEC = {"init", "sbin/lab-shell", "usr/bin/flask", "usr/local/bin/web",
        "usr/local/bin/lab-srcwatch", "usr/local/bin/lab-sync"}
STUDENT = 1000
# Not copied from the lab's folders into the image or the zips
JUNK = {".DS_Store", "__pycache__", "instance", ".venv"}


def log(msg):
    print(msg, flush=True)


# ---------------------------------------------------------------- file tree

class Tree:
    """A root filesystem in memory: path -> entry.  Paths have no leading /."""

    def __init__(self):
        self.e = {}

    @staticmethod
    def norm(path):
        path = path.lstrip("/")
        while path.startswith("./"):
            path = path[2:]
        return "" if path == "." else path.rstrip("/")

    def _parents(self, path, mtime):
        parts = path.split("/")[:-1]
        for i in range(1, len(parts) + 1):
            d = "/".join(parts[:i])
            if d not in self.e:
                self.e[d] = dict(kind="dir", mode=0o755, uid=0, gid=0, mtime=mtime)

    def add(self, path, kind, mode, uid=0, gid=0, mtime=0, data=b"", target="", rdev=(0, 0)):
        path = self.norm(path)
        if not path:
            return
        self._parents(path, mtime)
        old = self.e.get(path)
        if kind == "dir" and old and old["kind"] == "dir":
            old.update(mode=mode, uid=uid, gid=gid)
            return
        if old and old["kind"] == "dir" and kind != "dir":
            self.remove(path)
        self.e[path] = dict(kind=kind, mode=mode, uid=uid, gid=gid, mtime=mtime,
                            data=data, target=target, rdev=rdev)

    def file(self, path, data, mode=0o644, uid=0, gid=0, mtime=0):
        self.add(path, "file", mode, uid, gid, mtime, data=data)

    def dir(self, path, mode=0o755, uid=0, gid=0, mtime=0):
        self.add(path, "dir", mode, uid, gid, mtime)

    def symlink(self, path, target, mtime=0):
        self.add(path, "symlink", 0o777, mtime=mtime, target=target)

    def remove(self, path):
        """Removes path and everything below it."""
        path = self.norm(path)
        for p in [p for p in self.e if p == path or p.startswith(path + "/")]:
            del self.e[p]

    def exists(self, path):
        return self.norm(path) in self.e

    def names(self):
        return {p.rsplit("/", 1)[-1] for p in self.e}

    # ---- input
    def add_tar(self, tar):
        """Unpacks a package's data.tar (metadata files .PKGINFO etc. skipped)."""
        data_of = {}
        for m in tar.getmembers():
            name = self.norm(m.name)
            if not name or name.startswith("."):
                continue
            perm = m.mode & 0o7777
            if m.isdir():
                self.dir(name, perm, m.uid, m.gid, int(m.mtime))
            elif m.isreg():
                data = tar.extractfile(m).read()
                data_of[name] = data
                self.file(name, data, perm, m.uid, m.gid, int(m.mtime))
            elif m.issym():
                self.symlink(name, m.linkname, int(m.mtime))
            elif m.islnk():           # hard link: a copy of the earlier file
                self.file(name, data_of[self.norm(m.linkname)], perm, m.uid, m.gid, int(m.mtime))
            elif m.ischr():
                self.add(name, "char", perm, m.uid, m.gid, int(m.mtime), rdev=(m.devmajor, m.devminor))

    def add_disk(self, src, dst, uid=0, gid=0, skip_home=False):
        """Copies a folder of this repository (rootfs/..., an example) into dst."""
        src = Path(src)
        for d, dirs, files in os.walk(src):
            dirs[:] = sorted(x for x in dirs if x not in JUNK)
            rel = Path(d).relative_to(src).as_posix()
            if skip_home and (rel == "home" or rel.startswith("home/")):
                dirs[:] = []
                continue
            base = dst if rel == "." else f"{dst}/{rel}".lstrip("/")
            if rel != ".":
                self.dir(base, 0o755, uid, gid, int(os.stat(d).st_mtime))
            for n in sorted(files):
                if n in JUNK:
                    continue
                p = Path(d) / n
                st = os.lstat(p)
                path = f"{base}/{n}".lstrip("/")
                if stat.S_ISLNK(st.st_mode):
                    self.symlink(path, os.readlink(p), int(st.st_mtime))
                else:
                    x = st.st_mode & 0o111 or self.norm(path) in EXEC
                    self.file(path, p.read_bytes(), 0o755 if x else 0o644, uid, gid, int(st.st_mtime))

    @classmethod
    def from_cpio(cls, blob):
        t = cls()
        i = 0
        links = {}
        while True:
            assert blob[i:i + 6] in (b"070701", b"070702"), f"bad cpio header at {i}"
            f = [int(blob[i + 6 + 8 * k:i + 14 + 8 * k], 16) for k in range(13)]
            ino, mode, uid, gid, nlink, mtime, size = f[:7]
            rdev, namesize = (f[9], f[10]), f[11]
            name = blob[i + 110:i + 110 + namesize - 1].decode()
            i = (i + 110 + namesize + 3) & ~3
            data = blob[i:i + size]
            i = (i + size + 3) & ~3
            if name == "TRAILER!!!":
                break
            path = cls.norm(name)
            if not path:
                continue
            kind = {stat.S_IFDIR: "dir", stat.S_IFREG: "file", stat.S_IFLNK: "symlink",
                    stat.S_IFCHR: "char"}.get(stat.S_IFMT(mode))
            if kind is None:
                continue
            t.e[path] = dict(kind=kind, mode=mode & 0o7777, uid=uid, gid=gid, mtime=mtime,
                             data=data if kind == "file" else b"",
                             target=data.decode() if kind == "symlink" else "", rdev=rdev)
            if kind == "file" and nlink > 1:        # newc: the data comes with the last link
                links.setdefault((ino, f[7], f[8]), []).append(path)
        for paths in links.values():
            data = next((t.e[p]["data"] for p in reversed(paths) if t.e[p]["data"]), b"")
            for p in paths:
                t.e[p]["data"] = data
        return t

    # ---- output
    def to_cpio_gz(self):
        out = io.BytesIO()

        def entry(ino, mode, e, name, data):
            nb = name.encode() + b"\0"
            rdev = e.get("rdev", (0, 0))
            fields = (ino, mode, e["uid"], e["gid"], 2 if e["kind"] == "dir" else 1, e["mtime"],
                      len(data), 0, 0, rdev[0], rdev[1], len(nb), 0)
            h = b"070701" + b"".join(b"%08X" % v for v in fields) + nb
            out.write(h + b"\0" * (-len(h) % 4) + data + b"\0" * (-len(data) % 4))

        kinds = {"dir": stat.S_IFDIR, "file": stat.S_IFREG, "symlink": stat.S_IFLNK, "char": stat.S_IFCHR}
        root = dict(kind="dir", uid=0, gid=0, mtime=max((e["mtime"] for e in self.e.values()), default=0))
        entry(1, stat.S_IFDIR | 0o755, root, ".", b"")
        for ino, path in enumerate(sorted(self.e), start=2):
            e = self.e[path]
            data = e["data"] if e["kind"] == "file" else e["target"].encode() if e["kind"] == "symlink" else b""
            entry(ino, kinds[e["kind"]] | e["mode"], e, path, data)
        trailer = dict(kind="file", uid=0, gid=0, mtime=0)
        entry(0, 0, trailer, "TRAILER!!!", b"")
        blob = out.getvalue()
        blob += b"\0" * (-len(blob) % 512)
        return gzip.compress(blob, compresslevel=9, mtime=0)


# ---------------------------------------------------------------- Alpine packages

def fetch(url, cache=None):
    if cache and cache.exists():
        return cache.read_bytes()
    log(f"  download {url}")
    with urllib.request.urlopen(url, timeout=120) as r:
        data = r.read()
    if cache:
        cache.parent.mkdir(parents=True, exist_ok=True)
        tmp = cache.with_name(cache.name + ".part")
        tmp.write_bytes(data)
        tmp.replace(cache)
    return data


def gzip_members(data):
    """An .apk (and APKINDEX.tar.gz) is several gzip streams back to back:
    [(compressed bytes, uncompressed bytes), ...]"""
    out = []
    while data:
        d = zlib.decompressobj(31)
        plain = d.decompress(data) + d.flush()
        used = len(data) - len(d.unused_data)
        out.append((data[:used], plain))
        data = d.unused_data
    return out


def verify_signature(members, what):
    """members[0] holds .SIGN.RSA[256].<key>: an RSA signature of the rest."""
    sig_tar = tarfile.open(fileobj=io.BytesIO(members[0][1]))
    m = sig_tar.getmembers()[0]
    match = re.match(r"\.SIGN\.RSA(256)?\.(.+)$", m.name)
    if not match:
        sys.exit(f"{what}: not signed ({m.name})")
    key = KEYS / match.group(2)
    if not key.exists():
        sys.exit(f"{what}: signed with unknown key {match.group(2)} (add it to scripts/alpine-keys/)")
    with tempfile.TemporaryDirectory() as t:
        sig, signed = Path(t, "sig"), Path(t, "signed")
        sig.write_bytes(sig_tar.extractfile(m).read())
        signed.write_bytes(b"".join(raw for raw, _ in members[1:]))
        r = subprocess.run(["openssl", "dgst", "-sha256" if match.group(1) else "-sha1",
                            "-verify", str(key), "-signature", str(sig), str(signed)],
                           capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"{what}: signature check FAILED\n{r.stdout}{r.stderr}")


class Alpine:
    def __init__(self, repo="main"):
        self.repo = repo
        url = f"{MIRROR}/v{ALPINE}/{repo}/{ARCH}/APKINDEX.tar.gz"
        cached = CACHE / f"APKINDEX-{repo}.tar.gz"
        try:
            data = fetch(url)                 # always the current index
            cached.parent.mkdir(parents=True, exist_ok=True)
            cached.write_bytes(data)
        except OSError as e:
            if not cached.exists():
                raise
            log(f"  offline ({e}): using the cached {cached.name}")
            data = cached.read_bytes()
        members = gzip_members(data)
        verify_signature(members, f"APKINDEX ({repo})")
        index = tarfile.open(fileobj=io.BytesIO(b"".join(plain for _, plain in members[1:])))
        text = index.extractfile("APKINDEX").read().decode()
        self.pkgs = {}
        for block in text.strip().split("\n\n"):
            rec = {line[0]: line[2:] for line in block.splitlines() if line[1:2] == ":"}
            if "P" in rec:
                self.pkgs[rec["P"]] = rec
        self.provider = {name: name for name in self.pkgs}
        for name, rec in self.pkgs.items():
            for p in rec.get("p", "").split():
                self.provider.setdefault(re.split(r"[=<>~]", p, maxsplit=1)[0], name)

    def resolve(self, names):
        """The packages and everything they depend on, in a stable order."""
        order, todo = [], list(names)
        while todo:
            dep = todo.pop(0)
            if dep.startswith("!"):
                continue
            name = re.split(r"[=<>~]", dep, maxsplit=1)[0]
            pkg = self.provider.get(name)
            if pkg is None:
                sys.exit(f"no package provides {name}")
            if pkg not in order:
                order.append(pkg)
                todo += self.pkgs[pkg].get("D", "").split()
        return order

    def version(self, pkg):
        return self.pkgs[pkg]["V"]

    def open(self, pkg):
        """The package's data.tar, after checking it against the index."""
        rec = self.pkgs[pkg]
        name = f"{pkg}-{rec['V']}.apk"
        cache = CACHE / name
        data = fetch(f"{MIRROR}/v{ALPINE}/{self.repo}/{ARCH}/{name}", cache)
        members = gzip_members(data)
        control_sum = "Q1" + base64.b64encode(hashlib.sha1(members[1][0]).digest()).decode()
        pkginfo = tarfile.open(fileobj=io.BytesIO(members[1][1])).extractfile(".PKGINFO").read().decode()
        datahash = re.search(r"^datahash = ([0-9a-f]+)$", pkginfo, re.M)
        if control_sum != rec["C"] or not datahash or \
                hashlib.sha256(b"".join(raw for raw, _ in members[2:])).hexdigest() != datahash.group(1):
            cache.unlink(missing_ok=True)
            sys.exit(f"{name}: checksum does not match the index (deleted from the cache; run again)")
        return tarfile.open(fileobj=io.BytesIO(b"".join(plain for _, plain in members[2:])))


# ---------------------------------------------------------------- shared steps

def inputs_mtime(*paths):
    newest = 0
    for top in paths:
        for d, dirs, files in os.walk(top):
            dirs[:] = [x for x in dirs if x not in JUNK]
            for n in files:
                if n not in JUNK:
                    newest = max(newest, int(os.lstat(os.path.join(d, n)).st_mtime))
    return newest


def madang_db(sql):
    """madang.db as the students get it: madang.sql run once."""
    with tempfile.TemporaryDirectory() as t:
        p = Path(t, "madang.db")
        con = sqlite3.connect(p)
        con.executescript(sql)
        con.close()
        return p.read_bytes()


def finish(tree, image, mtime, home_extra):
    """The overlays, the student's home and the mount points; then write the image."""
    tree.add_disk(REPO / "rootfs/common", "", skip_home=True)
    tree.add_disk(REPO / f"rootfs/{image}", "", skip_home=True)
    tree.remove("home/student")
    tree.dir("home", 0o755, mtime=mtime)
    tree.dir("home/student", 0o755, STUDENT, STUDENT, mtime)
    tree.add_disk(REPO / f"rootfs/{image}/home/student", "home/student", STUDENT, STUDENT)
    for rel, data in home_extra.items():
        tree.file(f"home/student/{rel}", data, 0o644, STUDENT, STUDENT, mtime)
    # The folder the page fills from the student's computer (lab-sync)
    tree.dir("home/student/vscode", 0o755, STUDENT, STUDENT, mtime)
    # Directories BusyBox init mounts on; /mnt/host is the 9p share
    for d in ("proc", "sys", "dev", "run", "mnt/9p", "root", "opt"):
        tree.dir(d, 0o755, mtime=mtime)
    tree.dir("root", 0o700, mtime=mtime)
    tree.dir("tmp", 0o1777, mtime=mtime)
    tree.symlink("mnt/host", "9p/host", mtime)
    # The kernel opens /dev/console for /init before devtmpfs is mounted.
    tree.add("dev/console", "char", 0o600, mtime=mtime, rdev=(5, 1))
    for p in PRUNE:
        tree.remove(p)
    out = REPO / "images" / image / "rootfs.cpio.gz"
    out.parent.mkdir(parents=True, exist_ok=True)
    blob = tree.to_cpio_gz()
    out.write_bytes(blob)
    size = sum(len(e.get("data", b"")) for e in tree.e.values())
    log(f"{out.relative_to(REPO)}: {len(tree.e)} entries, {size / 2**20:.1f} MB unpacked, "
        f"{len(blob) / 2**20:.1f} MB gzip")


def build_9p(image, files, mtime):
    """images/<image>/9p from a tar: /host (the page's share) and files {path: bytes}."""
    out = REPO / "images" / image / "9p"
    with tempfile.TemporaryDirectory() as t:
        tar_path = Path(t, "9p.tar")
        with tarfile.open(tar_path, "w", format=tarfile.GNU_FORMAT) as tar:
            def add_dir(name):
                ti = tarfile.TarInfo(name)
                ti.type, ti.mode, ti.mtime = tarfile.DIRTYPE, 0o755, mtime
                tar.addfile(ti)
            add_dir("host")
            dirs = sorted({str(Path(p).parent) for p in files} - {"."})
            for d in dirs:
                add_dir(d)
            for p, data in sorted(files.items()):
                ti = tarfile.TarInfo(p)
                ti.size, ti.mode, ti.mtime = len(data), 0o644, mtime
                tar.addfile(ti, io.BytesIO(data))
        shutil.rmtree(out, ignore_errors=True)
        (out / "base").mkdir(parents=True)
        v86 = REPO / "scripts" / "v86"
        for cmd in ([v86 / "fs2json.py", "--zstd", "--out", out / "fs.json", tar_path],
                    [v86 / "copy-to-sha256.py", "--zstd", tar_path, out / "base"]):
            r = subprocess.run([sys.executable, *cmd], capture_output=True, text=True)
            if r.returncode != 0:
                sys.exit(f"{cmd[0].name} failed:\n{r.stdout}{r.stderr}")
    (out / "base" / ".gitkeep").touch()      # an empty base/ for the SQLite image
    n = len(list((out / "base").glob("*.bin.zst")))
    log(f"{out.relative_to(REPO)}: fs.json + {n} file{'s' if n != 1 else ''}")


def write_zip(out, folders):
    """downloads/<name>.zip: {folder in zip: (source dir, extra {name: bytes})}"""
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for top, (src, extra) in folders.items():
            items = {}
            for d, dirs, files in os.walk(src):
                dirs[:] = sorted(x for x in dirs if x not in JUNK)
                for n in files:
                    if n not in JUNK:
                        p = Path(d) / n
                        items[f"{top}/{p.relative_to(src).as_posix()}"] = p.read_bytes()
            items.update({f"{top}/{k}": v for k, v in extra.items()})
            for name in sorted(items):
                zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                zi.external_attr = 0o644 << 16
                zi.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(zi, items[name])
    log(f"{out.relative_to(REPO)}: {out.stat().st_size // 1024} KB")


# ---------------------------------------------------------------- the images

def build_sqlite(alpine):
    log(f"== SQLite image (Alpine {ALPINE} {ARCH})")
    tree = Tree()
    pkgs = alpine.resolve(SQLITE_PACKAGES)
    log("  packages: " + ", ".join(f"{p}-{alpine.version(p)}" for p in pkgs))
    for p in pkgs:
        tree.add_tar(alpine.open(p))
    sql = (REPO / "data/madang.sql").read_bytes()
    mtime = inputs_mtime(REPO / "rootfs/common", REPO / "rootfs/sqlite", REPO / "data")
    finish(tree, "sqlite", mtime, {"madang.sql": sql, "madang.db": madang_db(sql.decode())})
    build_9p("sqlite", {}, mtime)
    write_zip(REPO / "downloads/madang_sqlite.zip", {
        "madang_sqlite": (REPO / "rootfs/sqlite/home/student", {"madang.sql": sql}),
    })


def flask_base():
    """(rootfs.cpio.gz bytes, flask.zip bytes, where they came from)"""
    lab = PYTHON_LAB / "images"
    if (lab / "rootfs.cpio.gz").exists():
        src = lab
    elif (REPO / "images/flask/rootfs.cpio.gz").exists():
        src = REPO / "images/flask"
        log(f"  no {PYTHON_LAB}: rebuilding on the current images/flask")
    else:
        sys.exit(f"no Python Lab image at {lab} (set PYTHON_LAB=...)")
    import json
    fs = json.loads((src / "9p/fs.json").read_text())
    py = next(n for n in fs["fsroot"] if n[0] == "py")
    entry = next(n for n in py[6] if n[0] == "flask.zip")
    raw = (src / "9p/base" / entry[6]).read_bytes()
    try:
        from compression import zstd      # Python 3.14
        flask_zip = zstd.decompress(raw)
    except ImportError:
        import zstandard
        flask_zip = zstandard.ZstdDecompressor().decompress(raw, max_output_size=entry[1])
    assert len(flask_zip) == entry[1], "flask.zip: size does not match fs.json"
    return (src / "rootfs.cpio.gz").read_bytes(), flask_zip, src


def build_flask(alpine):
    log("== Flask image (Python Lab + sqlite3 shell)")
    base, flask_zip, src = flask_base()
    log(f"  base: {src}/rootfs.cpio.gz")
    tree = Tree.from_cpio(gzip.decompress(base))
    # Python Lab serves pandas/matplotlib over 9p; this lab's 9p has Flask only.
    for p in list(tree.e):
        if re.fullmatch(r"usr/lib/python3\.\d+/site-packages/lab-9p\.pth", p):
            tree.remove(p)
    # The sqlite3 shell: one binary; its libraries are already there for Python.
    tree.add_tar(alpine.open("sqlite"))
    have = tree.names()
    for dep in alpine.pkgs["sqlite"].get("D", "").split():
        if dep.startswith("so:") and dep[3:] not in have:
            sys.exit(f"sqlite needs {dep[3:]}, which the Python Lab image does not have")
    log(f"  + sqlite-{alpine.version('sqlite')}")
    sql = (REPO / "data/madang.sql").read_bytes()
    mtime = inputs_mtime(REPO / "rootfs/common", REPO / "rootfs/flask", REPO / "data")
    # Every app that uses the bookstore database gets madang.sql; the apps
    # with templates share madang_web's stylesheet.
    css = (REPO / "rootfs/flask/home/student/madang_web/static/style.css").read_bytes()
    extra = {}
    for app_dir, styled in FLASK_DB_APPS.items():
        extra[f"{app_dir}/madang.sql"] = sql
        if styled:
            extra[f"{app_dir}/static/style.css"] = css
    finish(tree, "flask", mtime, extra)
    build_9p("flask", {"py/flask.zip": flask_zip}, mtime)
    write_zip(REPO / "downloads/madang_web.zip", {
        "madang_web": (REPO / "rootfs/flask/home/student/madang_web", {"madang.sql": sql}),
    })


def build_postgresql(alpine):
    log(f"== PostgreSQL image (Alpine {ALPINE} {ARCH})")
    pkgs = alpine.resolve(POSTGRES_PACKAGES)
    log("  packages: " + ", ".join(f"{p}-{alpine.version(p)}" for p in pkgs))
    sql = (REPO / "data/madang_pg.sql").read_bytes()
    mtime = inputs_mtime(REPO / "rootfs/common", REPO / "rootfs/postgresql", REPO / "data")
    home = {"madang.sql": sql}

    def tree():
        t = Tree()
        for p in pkgs:
            t.add_tar(alpine.open(p))
        # The cluster's directory, owned by the student (the server runs as student)
        for d in ("var/lib/postgresql", PGDATA):
            t.dir(d, 0o700 if d == PGDATA else 0o755, STUDENT, STUDENT, mtime)
        t.dir("run/postgresql", 0o775, STUDENT, STUDENT, mtime)      # the server's socket
        return t

    # The cluster: everything that goes into it, so a change makes a new one
    script = REPO / "scripts/make-pgdata.mjs"
    key = hashlib.sha256(b"\0".join([
        " ".join(f"{p}-{alpine.version(p)}" for p in pkgs).encode(), sql, script.read_bytes(),
    ])).hexdigest()[:16]
    cached = CACHE / f"pgdata-{key}.tar"
    if not cached.exists():
        log("  no cached cluster: building the image without one and running initdb in it")
        finish(tree(), "postgresql", mtime, home)
        build_9p("postgresql", {}, mtime)
        r = subprocess.run(["node", str(script), str(cached)], cwd=REPO)
        if r.returncode != 0 or not cached.exists():
            sys.exit("make-pgdata.mjs failed")
    log(f"  cluster: {cached.relative_to(REPO)}")
    t = tree()
    with tarfile.open(cached) as tar:
        t.add_tar(tar)
    assert t.exists(f"{PGDATA}/PG_VERSION"), "the cached cluster has no PG_VERSION"
    finish(t, "postgresql", mtime, home)
    build_9p("postgresql", {}, mtime)


def main():
    labs = {"sqlite": build_sqlite, "flask": build_flask, "postgresql": build_postgresql}
    which = sys.argv[1:] or list(labs)
    unknown = set(which) - set(labs)
    if unknown:
        sys.exit(f"usage: {sys.argv[0]} [sqlite] [flask] [postgresql]   (unknown: {', '.join(sorted(unknown))})")
    alpine = Alpine("main")
    for name, build in labs.items():
        if name in which:
            build(alpine)


if __name__ == "__main__":
    main()
