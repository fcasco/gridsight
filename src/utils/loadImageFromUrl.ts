export interface LoadedUrlImage {
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  isExternalFallback: boolean;
}

function deriveNameFromUrl(rawUrl: string): string {
  try {
    if (rawUrl.startsWith('data:')) return 'Pasted Image';
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || parsed.hostname;
    const clean = decodeURIComponent(last).replace(/\.[^.]+$/, '').trim();
    return clean || parsed.hostname;
  } catch {
    return 'URL Reference';
  }
}

function measureImage(src: string, crossOrigin?: 'anonymous'): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.onload = () => {
      resolve({
        width: img.naturalWidth || 1000,
        height: img.naturalHeight || 1000,
      });
    };
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read image data'));
    reader.readAsDataURL(blob);
  });
}

export async function loadImageFromUrl(rawInput: string): Promise<LoadedUrlImage> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Please enter an image URL.');
  }

  let normalizedUrl = trimmed;
  if (!/^https?:\/\//i.test(normalizedUrl) && !/^data:image\//i.test(normalizedUrl)) {
    // Allow users to omit https:// when pasting a domain/path
    if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    } else {
      throw new Error('URL must start with https:// or http://');
    }
  }

  const name = deriveNameFromUrl(normalizedUrl);

  // Direct data:image URL
  if (/^data:image\//i.test(normalizedUrl)) {
    const dims = await measureImage(normalizedUrl);
    return {
      name,
      dataUrl: normalizedUrl,
      width: dims.width,
      height: dims.height,
      isExternalFallback: false,
    };
  }

  // Validate HTTP(S) URL syntax
  try {
    const parsed = new URL(normalizedUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// and https:// URLs are supported.');
    }
  } catch {
    throw new Error('Please enter a valid image URL.');
  }

  // Step 1: Try CORS fetch so we can store as offline data URL & support Edge Trace / PNG Export
  try {
    const res = await fetch(normalizedUrl, { mode: 'cors', referrerPolicy: 'no-referrer' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type && !blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') {
        throw new Error(`URL returned "${blob.type}" instead of an image.`);
      }
      const dataUrl = await blobToDataUrl(blob);
      const dims = await measureImage(dataUrl);
      return {
        name,
        dataUrl,
        width: dims.width,
        height: dims.height,
        isExternalFallback: false,
      };
    }
  } catch (err) {
    // If server explicitly returned a non-image content-type, surface that immediately
    if (err instanceof Error && err.message.includes('instead of an image')) {
      throw err;
    }
    // Otherwise fall through to direct <img> load without CORS
  }

  // Step 2: Direct <img> fallback when remote host blocks CORS fetch
  try {
    const dims = await measureImage(normalizedUrl);
    return {
      name,
      dataUrl: normalizedUrl,
      width: dims.width,
      height: dims.height,
      isExternalFallback: true,
    };
  } catch {
    throw new Error(
      'Could not load an image from that URL. Verify it links directly to an image (PNG, JPG, WebP, SVG) or copy & paste the image with Ctrl+V.'
    );
  }
}
