from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import unquote

from app.services.parsers.base import BaseParser, ParseResult

COMPOUND_SUFFIXES = (
    ".tar.gz",
    ".tar.bz2",
    ".tar.xz",
    ".tar.zst",
    ".tgz",
    ".tbz2",
    ".txz",
)

VERSION_PATTERNS = (
    # 2026-11-26 / 2026.11.26
    re.compile(r"(?<!\d)((?:19|20)\d{2}[-_.]\d{1,2}[-_.]\d{1,2})(?!\d)"),
    # v1.2.3 / 1.2.3-1 / 1.2.3+163 / 0.3.1-alpha3
    re.compile(
        r"(?i)(?<![0-9A-Za-z.])v?(\d+(?:\.\d+){1,4}(?:[-_+]\d+)*"
        r"(?:[-_.](?:alpha|beta|rc|pre|snapshot)\d*)?)(?![0-9A-Za-z])"
    ),
    # ntfsformac15.5.10
    re.compile(r"(?<=[A-Za-z])(\d+\.\d+\.\d+(?:\.\d+)?)(?![0-9A-Za-z])"),
    # jre-8u503
    re.compile(r"(?i)(?<![0-9A-Za-z])(\d+u\d+)(?![0-9A-Za-z])"),
    # eNSP V100R003C00
    re.compile(r"(?i)(?<![0-9A-Za-z])(V\d+R\d+(?:C\d+)?)(?![0-9A-Za-z])"),
    # 20260313
    re.compile(r"(?<!\d)((?:19|20)\d{6})(?!\d)"),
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
    "arm64": ["arm64", "aarch64", "apple silicon", "arm64-v8a"],
    "x64": ["x64", "x86_64", "x86-64", "amd64", "64bit", "64-bit", "win64"],
    "x86": ["x86", "win32", "32bit", "32-bit", "i386"],
    "armv7": ["armv7", "armeabi", "armeabi-v7a"],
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

# 出现在任意位置都视为安装器噪声的词
NOISE_WORDS = {
    "setup",
    "installer",
    "installation",
    "install",
    "full",
    "final",
    "multilingual",
    "portable",
    "green",
    "crack",
    "cracked",
    "patch",
    "keygen",
    "activator",
    "activate",
    "modified",
    "fixed",
    "release",
    "nsis",
    "stable",
    "beta",
    "alpha",
    "v",
    "ver",
    "version",
    "build",
    "solution",
}

PLATFORM_TOKENS = {
    "windows",
    "win",
    "win32",
    "win64",
    "macos",
    "mac",
    "osx",
    "linux",
    "android",
    "ios",
    "apk",
    "apks",
    "exe",
    "msi",
    "dmg",
    "pkg",
    "deb",
    "rpm",
    "appimage",
    "universal",
}

ARCH_TOKENS = {
    "x86",
    "x64",
    "x86_64",
    "amd64",
    "arm",
    "arm64",
    "aarch64",
    "armv7",
    "v8a",
    "armeabi",
    "32bit",
    "64bit",
}

MISC_NOISE = {
    "cn",
    "en",
    "zh",
    "domestic",
    "wm",
    "xclient",
    "xclient.info",
    "dist",
    "dist-info",
    "info",
    "tar",
    "gz",
    "zip",
    "rar",
    "7z",
    "www",
}

TRAILING_CONNECTORS = {"for", "with", "and", "the", "to", "of"}


def normalize_version(value: str) -> str:
    # 去掉构建哈希，如 2.1.0+e830916e...
    value = re.sub(r"\+[0-9a-fA-F]{12,}$", "", value)
    # 去掉紧跟在版本后的构建号，如 1.0.23-1、4.5.33+163
    if value.count(".") >= 1:
        value = re.sub(r"[-_+]\d+$", "", value)
    return value


def detect_platform(text: str, ext: str) -> str | None:
    lower = f"{text} {ext}".lower()
    if ext in {".apk", ".apks"}:
        return "android"
    if ext in {".dmg", ".pkg"}:
        return "macos"
    if ext in {".deb", ".rpm", ".appimage", ".fpk"}:
        return "linux"
    if ext in {".exe", ".msi", ".msix", ".appx"}:
        return "windows"
    if ext in {".iso", ".img"}:
        return "universal"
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


def _has_keyword(text: str, keyword: str) -> bool:
    if re.search(r"[\u4e00-\u9fff]", keyword):
        return keyword in text
    return (
        re.search(
            rf"(?i)(?<![a-z0-9]){re.escape(keyword)}(?![a-z0-9])",
            text,
        )
        is not None
    )


def detect_category(text: str, ext: str) -> str | None:
    lower = text.lower()
    if ext in {
        ".apk",
        ".apks",
        ".msi",
        ".msix",
        ".appx",
        ".dmg",
        ".pkg",
        ".iso",
        ".img",
        ".deb",
        ".rpm",
        ".appimage",
        ".fpk",
    }:
        return "official_installer"
    for category, keywords in CATEGORY_KEYWORDS:
        if any(_has_keyword(lower, keyword) for keyword in keywords):
            if category == "third_party_portable":
                return "third_party_portable"
            if category == "official_portable" and _has_keyword(lower, "crack"):
                return "cracked"
            return category
    return "official_installer"


def extract_version(text: str) -> str | None:
    value = unquote(text)
    for pattern in VERSION_PATTERNS:
        match = pattern.search(value)
        if match:
            return normalize_version(match.group(1))
    year = YEAR_RE.search(value)
    return year.group(1) if year else None


def _strip_compound_suffix(name: str) -> str:
    lower = name.lower()
    for suffix in COMPOUND_SUFFIXES:
        if lower.endswith(suffix):
            return name[: -len(suffix)]
    return Path(name).stem


def clean_product_name(text: str) -> str:
    name = unquote(text)
    name = re.sub(r"[（(【\[{][^）)】\]}]*[）)】\]}]", " ", name)
    name = re.sub(
        r"(?i)(?:build|rev|revision|commit)[\s._-]*[0-9A-Za-z]{4,}", " ", name
    )
    for pattern in VERSION_PATTERNS:
        name = pattern.sub(" ", name)
    name = re.sub(
        r"(?i)(?<![A-Za-z])(?:setup|installer|installation|install|full|final|"
        r"multilingual|portable|green|cracked|crack|patch|keygen|activator|"
        r"activate|modified|fixed|release|nsis|stable|beta|alpha)(?![A-Za-z])",
        " ",
        name,
    )
    name = re.sub(
        r"(?i)([A-Za-z0-9])(?:setup|installer|installation|install)(?=[\s._-]|$)",
        r"\1",
        name,
    )
    name = re.sub(r"(安装包|安装程序|绿色版|破解版|汉化版|便携版|中文版)$", "", name)
    name = re.sub(
        r"(?i)(?<![A-Za-z0-9])(?:x86[_-]64|x86-64|aarch64|amd64|arm64|armv7|"
        r"armeabi-v7a|arm64-v8a)(?![A-Za-z0-9])",
        " ",
        name,
    )
    name = name.replace("_", " ")
    name = re.sub(r"(?<=[A-Za-z0-9])-(?=[A-Za-z0-9])", " ", name)
    name = re.sub(
        r"\.(?=(?:windows|win32|win64|linux|macos|osx|mac|setup|installer|"
        r"portable|nsis|stable|release|xclient|dist-info|info)\b)",
        " ",
        name,
        flags=re.I,
    )
    name = re.sub(r"\.(?=[A-Z])", " ", name)
    # fndepot.v0.4.6 -> fndepot.v
    name = re.sub(r"(?i)[._\-\s]+v(?:er(?:sion)?)?\s*$", "", name)
    name = re.sub(r"\s+", " ", name).strip(" ._-")

    tokens = [token.strip("._-") for token in name.split(" ") if token.strip("._-")]
    keep_first_platform = (
        len(tokens) > 1
        and tokens[0].lower() in {"windows", "linux", "mac", "macos"}
        and re.match(r"^\d", tokens[1]) is not None
    )
    kept: list[str] = []
    for index, token in enumerate(tokens):
        lowered = token.lower()
        if keep_first_platform and index == 0:
            kept.append(token)
            continue
        if lowered in NOISE_WORDS or lowered in PLATFORM_TOKENS or lowered in ARCH_TOKENS:
            continue
        if lowered in MISC_NOISE:
            continue
        # Go 构建标签，如 go123
        if re.fullmatch(r"go\d+", lowered):
            continue
        if re.fullmatch(r"(?:[A-Za-z]?\d{6,}|[A-Za-z0-9]*\d{6,}[A-Za-z0-9]*)", token):
            continue
        if re.fullmatch(r"[0-9a-f]{7,}", lowered) and sum(ch.isdigit() for ch in token) >= 4:
            continue
        if re.search(r"\.(?:com|net|org|cn|io|info|me)$", lowered):
            continue
        kept.append(token)

    while kept and (
        kept[-1].lower() in TRAILING_CONNECTORS
        or re.fullmatch(r"[vV]?(?:19|20)\d{2}|\d{1,6}", kept[-1]) is not None
    ):
        kept.pop()
    cleaned = " ".join(kept).strip(" ._-")
    return cleaned[:200]


class FilenameParser(BaseParser):
    name = "filename"

    def parse(self, path: Path, rel_path: str, deep: bool = False) -> ParseResult:
        stem = _strip_compound_suffix(path.name)
        ext = path.suffix.lower()
        context = f"{rel_path} {stem} {ext}"
        version = extract_version(stem)
        product = clean_product_name(stem) or stem
        platform = detect_platform(context, ext)
        arch = detect_arch(context)
        category = detect_category(context, ext)
        confidence = 0.5
        if product and product != stem:
            confidence += 0.06
        if version:
            confidence += 0.08
        if platform:
            confidence += 0.04
        if arch:
            confidence += 0.02
        return ParseResult(
            product_name=product,
            version=version,
            platform=platform,
            arch=arch,
            category_hint=category,
            confidence=min(confidence, 0.72),
            extra={"parser": self.name, "rel_path": rel_path},
        )
