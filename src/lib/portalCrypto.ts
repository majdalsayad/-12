import type { PublicClientPortalPayload } from '../types/legal.ts';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('تنسيق التشفير غير صالح');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

export function generatePortalTokenId(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `cp_${toHex(bytes)}`;
}

export function generateRandomPin(digits = 6): string {
  const bytes = new Uint8Array(digits);
  crypto.getRandomValues(bytes);
  let pin = '';
  for (let i = 0; i < digits; i += 1) {
    pin += String(bytes[i] % 10);
  }
  return pin;
}

async function deriveAesGcmKey(
  pinCode: string,
  tokenId: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const secretMaterial = `${pinCode.trim()}::${tokenId.trim()}`;
  const encoded = new TextEncoder().encode(secretMaterial);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoded,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 60000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPortalPayload(
  payload: PublicClientPortalPayload,
  pinCode: string,
  tokenId: string
): Promise<{
  encryptedPayload: string;
  saltHex: string;
  ivHex: string;
}> {
  const cleanPin = pinCode.trim();
  if (cleanPin.length < 4) {
    throw new Error('يجب أن يتكون رمز الدخول من 4 أرقام أو رموز على الأقل.');
  }

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesGcmKey(cleanPin, tokenId, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    encryptedPayload: toBase64(new Uint8Array(ciphertext)),
    saltHex: toHex(salt),
    ivHex: toHex(iv),
  };
}

export async function decryptPortalPayload(params: {
  encryptedPayload: string;
  saltHex: string;
  ivHex: string;
  pinCode: string;
  tokenId: string;
}): Promise<PublicClientPortalPayload> {
  const cleanPin = params.pinCode.trim();
  if (!cleanPin) {
    throw new Error('يرجى إدخال رمز الدخول (PIN).');
  }

  const salt = fromHex(params.saltHex);
  const iv = fromHex(params.ivHex);
  const ciphertext = fromBase64(params.encryptedPayload);

  const key = await deriveAesGcmKey(cleanPin, params.tokenId, salt);

  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const json = new TextDecoder().decode(decrypted);
    return JSON.parse(json) as PublicClientPortalPayload;
  } catch {
    throw new Error('رمز الدخول غير صحيح أو تعذر فك تشفير بيانات البوابة.');
  }
}

export async function encryptPortalJson<T>(
  payload: T,
  pinCode: string,
  tokenId: string
): Promise<{
  encryptedPayload: string;
  saltHex: string;
  ivHex: string;
}> {
  const cleanPin = pinCode.trim();
  if (cleanPin.length < 4) {
    throw new Error('رمز الدخول غير صالح للتشفير.');
  }

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesGcmKey(cleanPin, tokenId, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );

  return {
    encryptedPayload: toBase64(new Uint8Array(ciphertext)),
    saltHex: toHex(salt),
    ivHex: toHex(iv),
  };
}

export async function decryptPortalJson<T>(params: {
  encryptedPayload: string;
  saltHex: string;
  ivHex: string;
  pinCode: string;
  tokenId: string;
}): Promise<T> {
  const cleanPin = params.pinCode.trim();
  if (!cleanPin) {
    throw new Error('يرجى إدخال رمز الدخول (PIN).');
  }

  const salt = fromHex(params.saltHex);
  const iv = fromHex(params.ivHex);
  const ciphertext = fromBase64(params.encryptedPayload);
  const key = await deriveAesGcmKey(cleanPin, params.tokenId, salt);

  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const json = new TextDecoder().decode(decrypted);
    return JSON.parse(json) as T;
  } catch {
    throw new Error('تعذر فك تشفير المرفق أو الرسالة.');
  }
}

export function generatePortalSubmissionId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `sub_${toHex(bytes)}`;
}

export const PORTAL_ALLOWED_UPLOAD_MIMES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
] as const;

export const MAX_PORTAL_ATTACHMENT_BYTES = 380 * 1024; // ~506KB base64, comfortably inside 650KB encrypted Firestore limit

export function isAllowedPortalMime(mimeType: string, fileName: string): boolean {
  const m = (mimeType || '').toLowerCase();
  const n = (fileName || '').toLowerCase();
  if ((PORTAL_ALLOWED_UPLOAD_MIMES as readonly string[]).includes(m)) return true;
  return /\.(pdf|png|jpe?g|webp|docx|txt)$/.test(n);
}

export function inferPortalMimeFromName(fileName: string, fallback = 'application/octet-stream'): string {
  const n = (fileName || '').toLowerCase();
  if (n.endsWith('.pdf')) return 'application/pdf';
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  if (n.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (n.endsWith('.txt')) return 'text/plain';
  return fallback;
}

export async function readPortalFileAsBase64(file: File): Promise<{
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
}> {
  const safeName = (file.name || 'document').trim().slice(0, 180);
  const mime = file.type || inferPortalMimeFromName(safeName);
  if (!isAllowedPortalMime(mime, safeName)) {
    throw new Error('صيغة الملف غير مدعومة. الصيغ المسموحة: PDF أو صور (PNG/JPG/WEBP) أو Word (.docx) أو TXT.');
  }

  // Auto-compress oversized images in browser so mobile camera photos fit safely in encrypted portal envelope
  if (mime.startsWith('image/') && file.size > MAX_PORTAL_ATTACHMENT_BYTES && typeof document !== 'undefined') {
    const compressed = await compressImageForPortal(file, MAX_PORTAL_ATTACHMENT_BYTES);
    return {
      fileName: safeName.replace(/\.(png|webp)$/i, '.jpg'),
      mimeType: 'image/jpeg',
      sizeBytes: compressed.sizeBytes,
      base64Data: compressed.base64Data,
    };
  }

  if (file.size > MAX_PORTAL_ATTACHMENT_BYTES) {
    throw new Error(
      `حجم الملف (${Math.round(file.size / 1024)} ك.ب) يتجاوز الحد الأقصى الآمن للبوابة المشفرة (380 ك.ب). يرجى ضغط الملف أو إرساله بصيغة أصغر.`
    );
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  return {
    fileName: safeName,
    mimeType: mime,
    sizeBytes: bytes.byteLength,
    base64Data: toBase64(bytes),
  };
}

async function compressImageForPortal(
  file: File,
  targetBytes: number
): Promise<{ sizeBytes: number; base64Data: string }> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة لتقليص حجمها.'));
      el.src = bitmapUrl;
    });

    const maxDims = [1400, 1100, 900];
    const qualities = [0.76, 0.62, 0.48];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('المتصفح لا يدعم ضغط الصور حالياً.');

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const commaIdx = dataUrl.indexOf(',');
        const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        const estimatedBytes = Math.floor((b64.length * 3) / 4);
        if (estimatedBytes <= targetBytes) {
          return { sizeBytes: estimatedBytes, base64Data: b64 };
        }
      }
    }
    throw new Error('حجم الصورة كبير جداً بعد الضغط؛ يرجى اختيار صورة أوضح بحجم أصغر.');
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function portalBase64ToBlob(base64Data: string, mimeType: string): Blob {
  const bytes = fromBase64(base64Data);
  return new Blob([bytes as BlobPart], { type: mimeType || 'application/octet-stream' });
}

