from __future__ import annotations

ARTIFACT_CATEGORIES = [
    "official_installer",
    "official_portable",
    "third_party_portable",
    "cracked",
    "plugin",
    "skin",
    "auxiliary",
    "other",
]

CATEGORY_LABELS = {
    "official_installer": "官方安装包",
    "official_portable": "官方绿色版",
    "third_party_portable": "第三方绿色版",
    "cracked": "破解版",
    "plugin": "插件",
    "skin": "皮肤",
    "auxiliary": "辅助",
    "other": "其他",
}

CATEGORY_DIRS = {
    "official_installer": "安装包",
    "official_portable": "官方绿色",
    "third_party_portable": "第三方绿色",
    "cracked": "破解",
    "plugin": "插件",
    "skin": "皮肤",
    "auxiliary": "辅助",
    "other": "其他",
}

PLATFORMS = ["windows", "macos", "linux", "android", "ios", "universal"]
PLATFORM_LABELS = {
    "windows": "Windows",
    "macos": "macOS",
    "linux": "Linux",
    "android": "Android",
    "ios": "iOS",
    "universal": "通用",
}
ARCHS = ["x64", "x86", "arm64", "armv7", "universal"]

ENTRY_TYPES = ["file", "link"]
ARTIFACT_STATUSES = ["active", "missing", "trashed"]
PARSE_STATUSES = ["pending", "parsed", "failed", "skipped"]
JOB_STATUSES = ["pending", "running", "success", "failed", "canceled"]
JOB_TYPES = [
    "scan_source",
    "scan_inbox",
    "reconcile_library",
    "parse_file",
    "rename_artifact",
    "organize_artifact",
    "check_link",
    "purge_trash",
    "ai_recognize",
]
ROLES = ["admin", "user"]
PERMISSION_KEYS = [
    "upload",
    "edit",
    "rename",
    "organize",
    "delete",
    "manage_links",
    "manage_users",
    "manage_settings",
]
PERMISSION_LABELS = {
    "upload": "上传",
    "edit": "编辑元数据",
    "rename": "重命名",
    "organize": "整理",
    "delete": "删除",
    "manage_links": "管理监控",
    "manage_users": "管理用户",
    "manage_settings": "管理设置",
}

DEFAULT_PERMISSIONS = {
    "upload": True,
    "edit": True,
    "rename": False,
    "organize": True,
    "delete": False,
    "manage_links": False,
    "manage_users": False,
    "manage_settings": False,
}

DEFAULT_FILENAME_TEMPLATES = {
    "official_installer": "{app}_{version}_{platform}_{arch}",
    "official_portable": "{app}_{version}_{platform}_Portable",
    "third_party_portable": "{app}_{version}_{platform}_{origin}_绿色版",
    "cracked": "{app}_{version}_{platform}_{credit}_{variant}",
    "plugin": "{app}_{item}_{version}",
    "skin": "{app}_{item}",
    "auxiliary": "{app}_{item}",
    "other": "{app}_{version}",
}

# 目录模板相对于 App 根目录；空段会被省略
DEFAULT_DIR_TEMPLATES = {
    "official_installer": "安装包/{platform}/{version}/{arch}",
    "official_portable": "官方绿色/{platform}/{version}/{arch}",
    "third_party_portable": "第三方绿色/{platform}/{version}/{arch}",
    "cracked": "破解/{platform}/{version}",
    "plugin": "插件/{item}/{version}",
    "skin": "皮肤/{item}",
    "auxiliary": "辅助/{item}",
    "other": "其他",
}

TEMPLATE_PLACEHOLDERS = [
    "{app}",
    "{developer}",
    "{app_category}",
    "{version}",
    "{platform}",
    "{arch}",
    "{item}",
    "{category}",
    "{credit}",
    "{origin}",
    "{variant}",
    "{note}",
    "{ext}",
    "{year}",
]

SUPPORTED_EXTENSIONS = {
    ".exe",
    ".msi",
    ".msix",
    ".appx",
    ".zip",
    ".7z",
    ".rar",
    ".tar",
    ".gz",
    ".apk",
    ".apks",
    ".iso",
    ".img",
    ".dmg",
    ".pkg",
    ".deb",
    ".rpm",
    ".appimage",
    ".fpk",
}

SETTING_KEYS = {
    "naming": "naming.templates",
    "naming.defaults": "naming.defaults",
    "organize": "organize.templates",
    "ai": "ai.config",
    "scanner": "scanner.config",
    "share": "share.defaults",
    "system": "system.config",
}
