"""文件系统安全原语：逐级 O_NOFOLLOW，避免 symlink/`..` 逃逸。"""

from __future__ import annotations

import os
import stat
from pathlib import Path, PurePosixPath


class PathSafetyError(ValueError):
    pass


def parse_relative(value: str) -> tuple[str, ...]:
    if not value or value in (".", "/"):
        return ()
    if "\x00" in value or "\\" in value:
        raise PathSafetyError("路径包含非法字符")
    path = PurePosixPath(value)
    if path.is_absolute() or ".." in path.parts or any(part in ("", ".") for part in path.parts):
        raise PathSafetyError("路径不允许跳出工作区")
    return tuple(path.parts)


def _open_dir(root: Path, parts: tuple[str, ...], create: bool = False) -> int:
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        for part in parts:
            try:
                nfd = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            except FileNotFoundError:
                if not create:
                    raise PathSafetyError("目录不存在") from None
                os.mkdir(part, dir_fd=fd)
                nfd = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = nfd
        return fd
    except Exception:
        os.close(fd)
        raise


def read_beneath(root: Path, parts: tuple[str, ...], max_bytes: int) -> bytes:
    if not parts:
        raise PathSafetyError("路径必须指向文件")
    *dirs, name = parts
    fd = _open_dir(root, tuple(dirs))
    try:
        file_fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=fd)
        try:
            size = os.fstat(file_fd).st_size
            if size > max_bytes:
                raise PathSafetyError(f"文件超过 {max_bytes // 1024} KB")
            chunks = []
            while True:
                chunk = os.read(file_fd, 64 * 1024)
                if not chunk:
                    break
                chunks.append(chunk)
            return b"".join(chunks)
        finally:
            os.close(file_fd)
    except OSError as exc:
        raise PathSafetyError("文件不存在或不是普通文件") from exc
    finally:
        os.close(fd)


def list_beneath(root: Path, parts: tuple[str, ...], limit: int = 200) -> list[dict]:
    fd = _open_dir(root, parts)
    try:
        names = sorted(os.listdir(fd))[:limit]
        rows = []
        for name in names:
            st = os.stat(name, dir_fd=fd, follow_symlinks=False)
            if stat.S_ISDIR(st.st_mode):
                kind = "dir"
            elif stat.S_ISLNK(st.st_mode):
                kind = "symlink"
            else:
                kind = "file"
            rows.append({"name": name, "kind": kind, "size": int(st.st_size)})
        return rows
    finally:
        os.close(fd)


def write_beneath(root: Path, parts: tuple[str, ...], content: bytes) -> int:
    if not parts:
        raise PathSafetyError("路径必须指向文件")
    *dirs, name = parts
    fd = _open_dir(root, tuple(dirs), create=True)
    temp = f".tmp-{os.getpid()}-{os.urandom(8).hex()}"
    try:
        try:
            st = os.stat(name, dir_fd=fd, follow_symlinks=False)
            if stat.S_ISLNK(st.st_mode):
                raise PathSafetyError("目标路径是符号链接")
        except FileNotFoundError:
            pass
        out_fd = os.open(
            temp,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
            0o600,
            dir_fd=fd,
        )
        try:
            view = memoryview(content)
            while view:
                written = os.write(out_fd, view)
                view = view[written:]
        finally:
            os.close(out_fd)
        os.replace(temp, name, src_dir_fd=fd, dst_dir_fd=fd)
        return len(content)
    finally:
        try:
            os.unlink(temp, dir_fd=fd)
        except FileNotFoundError:
            pass
        os.close(fd)
