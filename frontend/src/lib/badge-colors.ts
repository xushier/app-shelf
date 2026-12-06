import type { BadgeProps } from "@/components/ui/badge";

export const PLATFORM_BADGE: Record<string, BadgeProps["variant"]> = {
  windows: "sky",
  macos: "violet",
  linux: "orange",
  android: "teal",
  ios: "rose",
  universal: "indigo",
};

export const SOURCE_BADGE: Record<string, BadgeProps["variant"]> = {
  source: "sky",
  upload: "teal",
  link: "violet",
  local: "muted",
};

export const CATEGORY_BADGE: Record<string, BadgeProps["variant"]> = {
  official_installer: "sky",
  official_portable: "teal",
  third_party_portable: "orange",
  cracked: "rose",
  plugin: "violet",
  skin: "indigo",
  auxiliary: "muted",
  other: "outline",
};
