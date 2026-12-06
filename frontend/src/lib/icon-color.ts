import { useEffect, useMemo, useState } from "react";

export interface IconGradient {
  card: string;
  hero: string;
  /** 整页顶部低透明度环境色 */
  page: string;
}

const cache = new Map<string, IconGradient>();

function hashHue(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 360;
  }
  return hash;
}

function buildGradient(hue: number, saturation: number): IconGradient {
  return {
    card: `linear-gradient(135deg, hsl(${hue} ${saturation}% 55% / 0.16), hsl(${hue} ${saturation}% 55% / 0.04) 58%, transparent)`,
    hero: `linear-gradient(135deg, hsl(${hue} ${saturation}% 54% / 0.3), hsl(${hue} ${saturation}% 54% / 0.13) 46%, hsl(${hue} ${saturation}% 54% / 0.04) 72%, transparent 90%)`,
    page: [
      `radial-gradient(960px 520px at 8% -10%, hsl(${hue} ${saturation}% 55% / 0.14), transparent 70%)`,
      `radial-gradient(720px 420px at 92% -14%, hsl(${hue} ${saturation}% 55% / 0.08), transparent 72%)`,
    ].join(", "),
  };
}

function fallbackGradient(seed: string): IconGradient {
  return buildGradient(hashHue(seed || "app"), 38);
}

function extractHue(image: HTMLImageElement): number | null {
  try {
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    const buckets = new Array(24).fill(0);
    for (let index = 0; index < data.length; index += 4) {
      const red = data[index] / 255;
      const green = data[index + 1] / 255;
      const blue = data[index + 2] / 255;
      const alpha = data[index + 3] / 255;
      if (alpha < 0.4) continue;
      const max = Math.max(red, green, blue);
      const min = Math.min(red, green, blue);
      const lightness = (max + min) / 2;
      const delta = max - min;
      const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
      if (saturation < 0.12 || lightness < 0.12 || lightness > 0.92) continue;
      let hue = 0;
      if (max === red) hue = ((green - blue) / delta) % 6;
      else if (max === green) hue = (blue - red) / delta + 2;
      else hue = (red - green) / delta + 4;
      hue = (hue * 60 + 360) % 360;
      const weight = saturation * alpha * (1 - Math.abs(lightness - 0.5) * 1.3);
      buckets[Math.floor(hue / 15) % 24] += weight;
    }
    const best = buckets.indexOf(Math.max(...buckets));
    if (best < 0 || buckets[best] <= 0) return null;
    return best * 15 + 7;
  } catch {
    return null;
  }
}

export function useIconGradient(src: string | null | undefined, seed: string): IconGradient {
  const fallback = useMemo(() => fallbackGradient(seed), [seed]);
  const [gradient, setGradient] = useState<IconGradient>(
    () => (src ? cache.get(src) : undefined) || fallback
  );

  useEffect(() => {
    if (!src) {
      setGradient(fallback);
      return;
    }
    const cached = cache.get(src);
    if (cached) {
      setGradient(cached);
      return;
    }
    let alive = true;
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      const hue = extractHue(image);
      const next = hue === null ? fallback : buildGradient(hue, 42);
      cache.set(src, next);
      if (alive) setGradient(next);
    };
    image.onerror = () => {
      cache.set(src, fallback);
      if (alive) setGradient(fallback);
    };
    image.src = src;
    return () => {
      alive = false;
    };
  }, [src, fallback]);

  return gradient;
}
