from __future__ import annotations

import re
from pathlib import Path

from app.services.parsers.base import BaseParser, ParseResult

VERSION_RE = re.compile(
    r"(?i)(?<![\w.])(?:version|ver|v|build)?[\s_-]*(\d+(?:\.\d+){1,4})(?![\w.])"
)
YEAR_RE = re.compile(r"(?<!\d)(19\d{2}|20\d{2})(?!\d)")

PLATFORM_KEYWORDS = {
    "windows": ["windows", "win64", "win32", "win", "exe", "msi"],
    "macos": ["macos", "mac os", "osx", "mac", "dmg", "pkg"],
    "linux": ["linux", "ubuntu", "debian", "appimage", "deb", "rpm"],
    "android": ["android", "apk", "apks"],
    "ios": ["ios", "iphone", "ipad"],
}

ARCH_KEYWORDS = {
    "arm64": ["arm64", "aarch64", "apple silicon", "m1", "m2", "m3"],
    "x64": ["x64", "x86_64", "amd64", "64bit", "64-bit", "win64"],
    "x86": ["x86", "win32", "32bit", "32-bit", "i386"],
    "armv7": ["armv7", "armeabi"],
    "universal": ["universal", "universal2"],
}

CATEGORY_KEYWORDS = [
    ("cracked", ["crack", "cracked", "破解", "patch", "keygen", "注册机", "授权"]),
    ("plugin", ["plugin", "插件", "addon", "add-in", "extension"]),
    ("skin", ["skin", "皮肤", "theme", "主题"]),
    ("auxiliary", ["辅助", "helper", "tool", "工具", "fix"]),
    ("third_party_portable", ["第三方", "修改版", "汉化版", "绿色版", "green"]),
    ("official_portable", ["portable", "绿色", "免安装"]),
]

JUNK_TOKENS = {
    "setup",
    "installer",
    "install",
    "full",
    "final",
    "crack",
    "cracked",
    "破解",
    "patch",
    "keygen",
    "portable",
    "绿色",
    "绿色版",
    "免安装",
    "win",
    "win32",
    "win64",
    "windows",
    "x86",
    "x64",
    "x86_64",
    "amd64",
    "arm64",
    "aarch64",
    "mac",
    "macos",
    "osx",
    "linux",
    "android",
    "apk",
    "v",
    "version",
    "build",
    "multilingual",
    "多语言",
    "中文",
    "汉化",
    "beta",
    "alpha",
}


def detect_platform(text: str, ext: str) -> str | None:
    lower = f"{text} {ext}".lower()
    if ext in {".apk", ".apks"}:
        return "android"
    if ext in {".dmg", ".pkg"}:
        return "macos"
    if ext in {".deb", ".rpm", ".appimage"}:
        return "linux"
    if ext in {".exe", ".msi", ".msix", ".appx"}:
        return "windows"
    for platform, keywords in PLATFORM_KEYWORDS.items():
        if any(keyword in lower for keyword in keywords):
            return platform
    return None


def detect_arch(text: str) -> str | None:
    lower = text.lower()
    for arch, keywords in ARCH_KEYWORDS.items():
        if any(keyword in lower for keyword in keywords):
            return arch
    return None


def detect_category(text: str, ext: str) -> str | None:
    lower = text.lower()
    if ext in {".apk", ".apks", ".msi", ".msix", ".appx", ".dmg", ".pkg"}:
        return "official_installer"
    for category, keywords in CATEGORY_KEYWORDS:
        if any(keyword in lower for keyword in keywords):
            if category == "third_party_portable":
                return "third_party_portable"
            if category == "official_portable" and "crack" in lower:
                return "cracked"
            return category
    return "official_installer"


def extract_version(text: str) -> str | None:
    match = VERSION_RE.search(text)
    if match:
        return match.group(1)
    year = YEAR_RE.search(text)
    return year.group(1) if year else None


def clean_product_name(text: str) -> str:
    name = re.sub(r"[\[\](){}【】]", " ", text)
    name = re.sub(r"[._]+", " ", name)
    name = VERSION_RE.sub(" ", name)
    name = re.sub(r"(?i)\b(build|version|ver)\s*\d+\b", " ", name)
    tokens = [token for token in re.split(r"\s+|[-]+", name) if token]
    kept: list[str] = []
    for token in tokens:
        lowered = token.lower().strip()
        if not lowered or lowered in JUNK_TOKENS:
            continue
        if re.fullmatch(r"v?\d+(\.\d+)*", lowered):
            continue
        if re.fullmatch(r"(19|20)\d{2}", lowered):
            kept.append(token)
            continue
        kept.append(token)
    cleaned = " ".join(kept).strip(" -_")
    return cleaned[:200]


class FilenameParser(BaseParser):
    name = "filename"

    def parse(self, path: Path, rel_path: str, deep: bool = False) -> ParseResult:
        stem = path.stem
        ext = path.suffix.lower()
        context = f"{rel_path} {stem} {ext}"
        version = extract_version(stem)
        product = clean_product_name(stem) or stem
        platform = detect_platform(context, ext)
        arch = detect_arch(context)
        category = detect_category(context, ext)
        confidence = 0.42
        if product and product != stem:
            confidence = 0.48
        if version:
            confidence += 0.06
        return ParseResult(
            product_name=product,
            version=version,
            platform=platform,
            arch=arch,
            category_hint=category,
            confidence=min(confidence, 0.6),
            extra={"parser": self.name, "rel_path": rel_path},
        )
