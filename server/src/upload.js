// Shared image-upload helper (product photos, review photos).
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const uploadDir = path.resolve(__dirname, '../../assets/uploads');
fs.mkdirSync(uploadDir, { recursive: true });

// Map validated mimetypes to server-controlled extensions.
// SECURITY (2026-11-03 audit): the extension MUST come from the validated
// mimetype, never from the client-supplied original filename — otherwise a
// part declaring image/png with filename x.html would be stored as .html
// and served as text/html (stored XSS).
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
      const ext = EXT_BY_MIME[file.mimetype] || '.jpg';
      cb(null, 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + ext);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    if (EXT_BY_MIME[file.mimetype]) cb(null, true);
    else cb(new Error('Only JPEG, PNG, WebP or GIF images.'));
  },
});

export function handleUpload(req, res, onOk) {
  upload.single('image')(req, res, err => {
    if (err) return res.status(400).json({ ok: false, error: err.message });
    if (!req.file) return res.status(400).json({ ok: false, error: 'No image received.' });
    const url = '/assets/uploads/' + req.file.filename;
    if (onOk) { try { onOk(url, Math.round(req.file.size / 1024)); } catch (e) {} }
    res.status(201).json({ ok: true, url });
  });
}
