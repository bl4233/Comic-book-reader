#!/usr/bin/env python3
"""Stage a verified EPUB spine as CBZ page segments, never issue splits.

The output is an import staging directory outside Git. Original EPUB and
extracted source files are read-only. Segment names and metadata explicitly
identify source-page ranges, not comic issue numbers.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import posixpath
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import unquote
import xml.etree.ElementTree as ET

DEFAULT_SOURCE = Path(
    r"D:\Downloads\Marvel_comics_organised\01_Doctor_Doom"
    r"\Doctor_Doom_Book_of_Doom_Omnibus\epub_contents"
)
DEFAULT_BOOK_JSON = DEFAULT_SOURCE.parent / "book.json"
DEFAULT_OUTPUT = Path(r"D:\Downloads\Marvel_comics_organised\Doom_Book_of_Doom_Reader_Parts")
EXPECTED_SOURCE_SHA256 = "54604c6ea64a7e4daf87ad3f7b74ea947525adfdadb18cc96a1ab126e72bf647"
OPF_NS = {"opf": "http://www.idpf.org/2007/opf"}

def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def safe_source_file(root: Path, relative_path: str) -> Path:
    resolved = (root / Path(*Path(relative_path).parts)).resolve()
    root_resolved = root.resolve()
    try:
        resolved.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(f"Source reference escapes EPUB folder: {relative_path}") from exc
    if not resolved.is_file():
        raise FileNotFoundError(f"Missing page asset: {resolved}")
    return resolved

def collect_spine_pages(root: Path) -> list[Path]:
    package_path = root / "content.opf"
    if not package_path.is_file():
        raise FileNotFoundError(f"Missing EPUB package: {package_path}")

    package = ET.parse(package_path).getroot()
    manifest: dict[str, str] = {}
    for item in package.findall(".//opf:manifest/opf:item", OPF_NS):
        item_id = item.attrib.get("id")
        href = item.attrib.get("href")
        media_type = item.attrib.get("media-type", "")
        if item_id and href:
            manifest[item_id] = href

    spine = package.findall(".//opf:spine/opf:itemref", OPF_NS)
    if not spine:
        raise ValueError("EPUB spine is empty.")

    page_paths: list[Path] = []
    seen: set[Path] = set()
    for ordinal, itemref in enumerate(spine, start=1):
        item_id = itemref.attrib.get("idref", "")
        href = manifest.get(item_id)
        if not href:
            raise ValueError(f"Spine entry {ordinal} has no manifest item: {item_id}")

        xhtml_relative = unquote(href.replace("\\", "/"))
        xhtml_path = safe_source_file(root, xhtml_relative)
        document = ET.parse(xhtml_path).getroot()
        images = [
            element.attrib["src"]
            for element in document.iter()
            if element.tag.rsplit("}", 1)[-1].lower() == "img"
            and element.attrib.get("src")
        ]
        if len(images) != 1:
            raise ValueError(
                f"Spine page {ordinal} ({href}) has {len(images)} image sources; expected exactly one."
            )

        image_source = unquote(images[0].split("?", 1)[0].split("#", 1)[0])
        image_relative = posixpath.normpath(
            posixpath.join(posixpath.dirname(xhtml_relative), image_source)
        )
        image_path = safe_source_file(root, image_relative)
        if image_path in seen:
            raise ValueError(f"Duplicate image in EPUB spine at page {ordinal}: {image_path}")
        seen.add(image_path)
        page_paths.append(image_path)

    return page_paths

def stage(source: Path, book_json: Path, output: Path, pages_per_part: int) -> None:
    if not source.is_dir():
        raise NotADirectoryError(source)
    if output.exists():
        raise FileExistsError(
            f"Output already exists; refusing to overwrite: {output}\n"
            "Move or rename that staging folder yourself before rerunning."
        )
    if pages_per_part < 1 or pages_per_part > 100:
        raise ValueError("--pages-per-part must be between 1 and 100.")

    metadata = json.loads(book_json.read_text(encoding="utf-8"))
    expected_hash = str(metadata.get("sha256", EXPECTED_SOURCE_SHA256)).lower()
    if expected_hash != EXPECTED_SOURCE_SHA256:
        raise ValueError("book.json source hash differs from the verified expected SHA-256.")
    source_file_name = metadata.get("source_file")
    original_source = Path(r"D:\Downloads\Marvel comics") / str(source_file_name)
    if not original_source.is_file():
        raise FileNotFoundError(f"Original EPUB not found: {original_source}")
    actual_hash = sha256_file(original_source)
    if actual_hash.lower() != expected_hash:
        raise ValueError(
            "Original EPUB SHA-256 mismatch. No files were staged.\n"
            f"Expected: {expected_hash}\nActual:   {actual_hash}"
        )

    pages = collect_spine_pages(source)
    expected_count = int(metadata.get("embedded_image_count", 0))
    if expected_count and len(pages) != expected_count:
        raise ValueError(
            f"Spine has {len(pages)} pages but book.json records {expected_count} embedded images."
        )

    total_bytes = sum(path.stat().st_size for path in pages)
    part_count = (len(pages) + pages_per_part - 1) // pages_per_part
    output.parent.mkdir(parents=True, exist_ok=True)
    staging_parent = output.parent
    temp_root = Path(tempfile.mkdtemp(prefix=".doom-segment-staging-", dir=staging_parent))
    final_temp = temp_root / output.name
    final_temp.mkdir()

    manifest = {
        "title": "Doctor Doom: The Book of Doom Omnibus",
        "publication_year": 2022,
        "asset_type": "collected_edition_page_segments",
        "boundary_status": "issue_story_boundaries_unverified",
        "boundary_warning": (
            "Each CBZ is a consecutive technical page segment in EPUB spine order. "
            "It is not a verified comic issue or story boundary."
        ),
        "source_file": original_source.name,
        "source_sha256": actual_hash,
        "source_size_bytes": original_source.stat().st_size,
        "spine_page_count": len(pages),
        "pages_per_part": pages_per_part,
        "segment_count": part_count,
        "segments": [],
    }

    try:
        for part_index in range(part_count):
            start = part_index * pages_per_part
            end = min(start + pages_per_part, len(pages))
            first_page = start + 1
            last_page = end
            part_number = part_index + 1
            filename = (
                "Doctor Doom The Book of Doom Omnibus (2022) "
                f"Part {part_number:02d} (Pages {first_page:04d}-{last_page:04d}).cbz"
            )
            cbz_path = final_temp / filename

            with zipfile.ZipFile(
                cbz_path, "w", compression=zipfile.ZIP_STORED, allowZip64=True
            ) as archive:
                for page_number, source_path in enumerate(pages[start:end], start=first_page):
                    extension = source_path.suffix.lower()
                    if extension not in {".jpg", ".jpeg", ".png", ".webp"}:
                        raise ValueError(f"Unsupported page image type: {source_path}")
                    archive_name = f"pages/{page_number:04d}{extension}"
                    archive.write(source_path, archive_name)

            with zipfile.ZipFile(cbz_path, "r") as archive:
                corrupt = archive.testzip()
                image_entries = [
                    name for name in archive.namelist()
                    if Path(name).suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
                ]
                if corrupt:
                    raise RuntimeError(f"CBZ integrity check failed for {filename}: {corrupt}")
                if len(image_entries) != end - start:
                    raise RuntimeError(
                        f"Page count mismatch in {filename}: {len(image_entries)}"
                    )

            part_hash = sha256_file(cbz_path)
            segment = {
                "part": part_number,
                "filename": filename,
                "page_start": first_page,
                "page_end": last_page,
                "page_count": end - start,
                "size_bytes": cbz_path.stat().st_size,
                "image_payload_bytes": sum(path.stat().st_size for path in pages[start:end]),
                "sha256": part_hash,
                "object_key": (
                    "comics/doctor-doom-the-book-of-doom-omnibus/2022/"
                    f"part-{part_number:02d}-pages-{first_page:04d}-{last_page:04d}.cbz"
                ),
                "reader_label": (
                    f"Part {part_number:02d} · pages {first_page}–{last_page}"
                ),
                "is_issue_boundary": False,
            }
            manifest["segments"].append(segment)
            print(
                f"[{part_number:02d}/{part_count:02d}] {filename} "
                f"({segment['size_bytes'] / (1024 * 1024):.1f} MiB)"
            )

        (final_temp / "reader_manifest.json").write_text(
            json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        (final_temp / "SOURCE_AND_BOUNDARY_NOTE.txt").write_text(
            "DOCTOR DOOM: THE BOOK OF DOOM OMNIBUS (2022)\n"
            "Reader-copy page segments in EPUB spine order.\n"
            "These files are consecutive page segments, NOT individual comic issues.\n"
            "Do not infer story or issue boundaries from segment edges.\n"
            "Original EPUB and extracted source files were read only.\n",
            encoding="utf-8",
        )

        # Re-verify all staged files before atomically exposing the output folder.
        if len(manifest["segments"]) != part_count:
            raise RuntimeError("Staged segment count mismatch.")
        if sum(s["page_count"] for s in manifest["segments"]) != len(pages):
            raise RuntimeError("Staged pages do not cover the entire EPUB spine.")
        if sum(s["image_payload_bytes"] for s in manifest["segments"]) != total_bytes:
            raise RuntimeError("CBZ image payload byte total does not match source image byte total.")

        if output.exists():
            raise FileExistsError(f"Output appeared while staging; refusing overwrite: {output}")
        os.replace(final_temp, output)
        print()
        print(f"Verified {len(pages)} source pages across {part_count} CBZ parts.")
        print(f"Image payload: {total_bytes / (1024**3):.3f} GiB")
        print(f"Staging folder: {output}")
        print("No source archive or audit file was modified.")
    except Exception:
        shutil.rmtree(temp_root, ignore_errors=True)
        raise
    finally:
        if temp_root.exists():
            shutil.rmtree(temp_root, ignore_errors=True)

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--book-json", type=Path, default=DEFAULT_BOOK_JSON)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--pages-per-part", type=int, default=40)
    args = parser.parse_args()
    stage(args.source, args.book_json, args.output, args.pages_per_part)
    return 0

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"ERROR: {error}", file=sys.stderr)
        raise SystemExit(1)