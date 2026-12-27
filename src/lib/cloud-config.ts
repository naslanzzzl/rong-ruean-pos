"use client";

export const GAS_URL_STORAGE_KEY = "rr_pos_gas_webapp_url";
export const GAS_SESSION_TOKEN_KEY = "rr_pos_gas_session_token";

let cachedRepoGasUrl: string | null = null;
let repoConfigPromise: Promise<string> | null = null;

export function getBasePath(): string {
  return process.env.NEXT_PUBLIC_BASE_PATH || "";
}

export function isStaticPagesBuild(): boolean {
  return process.env.NEXT_PUBLIC_STATIC_MODE === "true";
}

export function resolveAssetUrl(url?: string | null): string {
  if (!url) return "";
  if (
    url.startsWith("data:") ||
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("blob:")
  ) {
    return url;
  }
  const base = getBasePath();
  if (base && url.startsWith("/") && !url.startsWith(`${base}/`)) {
    return `${base}${url}`;
  }
  return url;
}

export function normalizeSlipImageUrl(url?: string | null): string {
  if (!url) return "";
  let s = String(url).trim();
  // Repair legacy double-prefixed data URLs (e.g. data:image/jpeg;base64,data:image/jpeg;base64,...)
  const secondDataIdx = s.indexOf("data:", 5);
  if (s.startsWith("data:") && secondDataIdx > 0) {
    s = s.slice(secondDataIdx);
  }
  // Convert Google Drive HTML viewer link to direct image thumbnail URL
  const driveMatch = s.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (driveMatch && driveMatch[1]) {
    return `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w1200`;
  }
  return resolveAssetUrl(s);
}

export async function loadRepoCloudConfig(): Promise<string> {
  if (cachedRepoGasUrl !== null) return cachedRepoGasUrl;
  if (typeof window === "undefined") return "";
  if (repoConfigPromise) return repoConfigPromise;
  repoConfigPromise = (async (): Promise<string> => {
    try {
      const base = getBasePath();
      const fetcher = window.__rrOriginalFetch || window.fetch.bind(window);
      const res = await fetcher(`${base}/cloud-config.json`, {
        cache: "no-store",
      });
      if (res && res.ok) {
        const json = await res.json();
        if (json && typeof json.gasWebAppUrl === "string" && json.gasWebAppUrl.trim()) {
          const url = json.gasWebAppUrl.trim();
          cachedRepoGasUrl = url;
          return url;
        }
      }
    } catch {
      // Ignore missing cloud-config.json
    }
    cachedRepoGasUrl = "";
    return "";
  })();
  return repoConfigPromise;
}

export function getConfiguredGasUrl(): string {
  if (typeof window === "undefined") return "";
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("gas");
    if (fromQuery && fromQuery.startsWith("https://script.google.com/")) {
      window.localStorage.setItem(GAS_URL_STORAGE_KEY, fromQuery.trim());
      return fromQuery.trim();
    }
    const stored = window.localStorage.getItem(GAS_URL_STORAGE_KEY);
    if (stored && stored.trim()) return stored.trim();
  } catch {
    // Ignore storage access errors
  }
  return cachedRepoGasUrl || process.env.NEXT_PUBLIC_GAS_URL || "";
}

export function setConfiguredGasUrl(url: string): void {
  if (typeof window === "undefined") return;
  const trimmed = url.trim();
  if (trimmed) {
    window.localStorage.setItem(GAS_URL_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(GAS_URL_STORAGE_KEY);
  }
  window.dispatchEvent(new CustomEvent("rr-cloud-config-changed"));
}

/**
 * Resize & compress an uploaded shop logo image to <= 220x220 so it fits cleanly
 * inside a single Google Sheets cell (< 45,000 chars), localStorage, and SQLite.
 */
export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("อ่านไฟล์รูปภาพไม่สำเร็จ"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("รูปแบบไฟล์รูปภาพไม่ถูกต้อง"));
      img.onload = () => {
        const maxSize = 200;
        let width = img.width;
        let height = img.height;
        if (width > maxSize || height > maxSize) {
          if (width >= height) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          } else {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("ไม่สามารถประมวลผลรูปโลโก้ได้"));
          return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // Prefer WebP for transparent compact logos; fallback to PNG/JPEG if still large
        let dataUrl = canvas.toDataURL("image/webp", 0.86);
        if (dataUrl.length > 42000) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.8);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Resize & compress an uploaded menu photo so it looks crisp in cards while staying
 * compact enough (< 42,000 chars) to store inside a single Google Sheets cell or localStorage.
 */
export async function compressMenuImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("อ่านไฟล์รูปภาพเมนูไม่สำเร็จ"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("รูปแบบไฟล์รูปภาพไม่ถูกต้อง"));
      img.onload = () => {
        const maxW = 420;
        const maxH = 320;
        let width = img.width;
        let height = img.height;
        const ratio = Math.min(maxW / width, maxH / height, 1);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("ไม่สามารถประมวลผลรูปเมนูได้"));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL("image/webp", 0.8);
        if (dataUrl.length > 42000) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        }
        if (dataUrl.length > 44000) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.55);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

declare global {
  interface Window {
    __rrOriginalFetch?: typeof window.fetch;
  }
}
