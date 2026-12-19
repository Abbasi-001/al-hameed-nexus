import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";

/**
 * Where files live. On a normal server (the office laptop or a VPS) they sit in a private folder on disk.
 * On Vercel there is no persistent disk, so when BLOB_READ_WRITE_TOKEN is set they go to a PRIVATE Vercel Blob store instead
 * (never public: they are only reachable through the same authorized endpoints either way).
 */
const blobEnabled = () => !!process.env.BLOB_READ_WRITE_TOKEN;

async function writeStored(rel: string, buf: Uint8Array): Promise<void> {
  if (blobEnabled()) {
    await put(rel, Buffer.from(buf), { access: "private", addRandomSuffix: false, allowOverwrite: false });
    return;
  }
  const abs = resolveInside(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buf, { flag: "wx" });
}

/** Private file storage OUTSIDE the web root. Files are only reachable through authorized endpoints. */
export function storageRoot(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.NEXUS_STORAGE_DIR ?? "storage");
}

export type ImageKind = "png" | "jpeg" | "webp";

/** Trust the file's bytes, never its name or the browser-supplied MIME type. */
export function detectImage(buf: Uint8Array): ImageKind | null {
  const b = buf;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return "webp";
  return null;
}

export const MIME: Record<ImageKind, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

export class StorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageError";
  }
}

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Saves an image under a server-generated random name. Returns the relative path to store in the DB. */
export async function saveImage(buf: Uint8Array, folder: "logos" | "avatars"): Promise<string> {
  if (buf.length === 0) throw new StorageError("Empty file");
  if (buf.length > MAX_IMAGE_BYTES) throw new StorageError("Image is larger than 2 MB");
  const kind = detectImage(buf);
  if (!kind) throw new StorageError("Only PNG, JPEG or WebP images are allowed");
  const rel = path.posix.join(folder, `${randomBytes(16).toString("hex")}.${kind === "jpeg" ? "jpg" : kind}`);
  resolveInside(rel); // refuse a bad path before anything is written
  await writeStored(rel, buf);
  return rel;
}

export const MAX_DOC_BYTES = 25 * 1024 * 1024;

export interface DetectedFile { ext: string; mime: string; isImage: boolean }

const OFFICE: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/**
 * Allow-list by CONTENT: PNG/JPEG/WebP, PDF, and DOCX/XLSX (ZIP container + matching extension).
 * Anything else (scripts, executables, HTML, SVG) is refused, whatever the file is called.
 */
export function detectFile(buf: Uint8Array, originalName: string): DetectedFile | null {
  const img = detectImage(buf);
  if (img) return { ext: img === "jpeg" ? "jpg" : img, mime: MIME[img], isImage: true };
  if (buf.length >= 5 && String.fromCharCode(...buf.subarray(0, 5)) === "%PDF-") return { ext: "pdf", mime: "application/pdf", isImage: false };
  const ext = path.extname(originalName).slice(1).toLowerCase();
  if (OFFICE[ext] && buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return { ext, mime: OFFICE[ext], isImage: false };
  return null;
}

/** Saves any allowed document under a random server-side name; returns what to record in the database. */
export async function saveDocument(buf: Uint8Array, originalName: string, opts: { folder?: string; maxBytes?: number } = {}) {
  const maxBytes = opts.maxBytes ?? MAX_DOC_BYTES;
  if (buf.length === 0) throw new StorageError("Empty file");
  if (buf.length > maxBytes) throw new StorageError(`File is larger than ${Math.round(maxBytes / (1024 * 1024) * 10) / 10} MB`);
  const kind = detectFile(buf, originalName);
  if (!kind) throw new StorageError("Allowed files: PDF, PNG, JPEG, WebP, DOCX, XLSX");
  const now = new Date();
  const rel = path.posix.join(opts.folder ?? "documents", String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0"), `${randomBytes(16).toString("hex")}.${kind.ext}`);
  resolveInside(rel); // refuse a bad path before anything is written
  await writeStored(rel, buf);
  return { rel, ext: kind.ext, mime: kind.mime, isImage: kind.isImage, size: buf.length, sha256: createHash("sha256").update(buf).digest("hex") };
}

/** Resolve a stored relative path and refuse anything that escapes the storage root (path traversal). */
export function resolveInside(rel: string, root = storageRoot()): string {
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new StorageError("Invalid storage path");
  return abs;
}

export async function readStored(rel: string): Promise<Buffer> {
  if (blobEnabled()) {
    resolveInside(rel);
    const r = await get(rel, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) throw new StorageError("File not found");
    return Buffer.from(await new Response(r.stream).arrayBuffer());
  }
  return fs.readFile(/* turbopackIgnore: true */ resolveInside(rel));
}

export async function removeStored(rel: string | null | undefined): Promise<void> {
  if (!rel) return;
  if (blobEnabled()) {
    resolveInside(rel);
    await del(rel);
    return;
  }
  await fs.rm(resolveInside(rel), { force: true });
}
