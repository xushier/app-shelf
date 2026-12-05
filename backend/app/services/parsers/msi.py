from __future__ import annotations

import subprocess
from pathlib import Path

from app.services.parsers.base import BaseParser, ParseResult


class MsiParser(BaseParser):
    name = "msi"

    def parse(self, path: Path, rel_path: str, deep: bool = False) -> ParseResult | None:
        try:
            completed = subprocess.run(
                ["msiinfo", "export", str(path), "Property"],
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
        if completed.returncode != 0:
            return None
        properties: dict[str, str] = {}
        for line in completed.stdout.splitlines()[1:]:
            parts = line.split("\t")
            if len(parts) >= 2:
                properties[parts[0]] = parts[1]
            elif " " in line:
                key, _, value = line.partition(" ")
                properties[key] = value.strip()
        product = properties.get("ProductName")
        if not product:
            return None
        return ParseResult(
            product_name=product,
            company=properties.get("Manufacturer"),
            version=properties.get("ProductVersion"),
            description=properties.get("ProductCode"),
            platform="windows",
            confidence=0.85,
            extra={"parser": self.name, "properties": properties},
        )
