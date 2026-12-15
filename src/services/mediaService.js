/**
 * FANATICS IMPORTS — ARMAZENAMENTO PERSISTENTE DE FOTOS (DISCO + BANCO POSTGRESQL/SQLITE)
 * Garante que fotos de produtos nunca sumam após reinicialização ou redeploy no Render.
 * Desenvolvido por Maycon Silva
 */

const fs = require('fs');
const path = require('path');
const { dbRun, dbGet } = require('../config/db');

const uploadDir = path.join(__dirname, '../../public/uploads');

function getMimeFromFilename(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

async function saveMediaBuffer(filename, buffer, mimeType) {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const safeName = path.basename(filename);
  const fullPath = path.join(uploadDir, safeName);
  fs.writeFileSync(fullPath, buffer);

  const finalMime = mimeType || getMimeFromFilename(safeName);
  const base64 = buffer.toString('base64');

  try {
    await dbRun(
      `INSERT INTO media_files (filename, mime_type, data_base64)
       VALUES (?, ?, ?)
       ON CONFLICT(filename) DO UPDATE SET mime_type = excluded.mime_type, data_base64 = excluded.data_base64`,
      [safeName, finalMime, base64]
    );
  } catch (err) {
    console.error('[MEDIA DB WARN] Falha ao persistir imagem no banco:', err.message);
  }

  return `/uploads/${safeName}`;
}

async function persistUploadedDiskFile(file) {
  if (!file || !file.filename || !file.path) return null;
  try {
    const buffer = fs.readFileSync(file.path);
    const mime = file.mimetype || getMimeFromFilename(file.filename);
    await dbRun(
      `INSERT INTO media_files (filename, mime_type, data_base64)
       VALUES (?, ?, ?)
       ON CONFLICT(filename) DO UPDATE SET mime_type = excluded.mime_type, data_base64 = excluded.data_base64`,
      [path.basename(file.filename), mime, buffer.toString('base64')]
    );
  } catch (err) {
    console.error('[MEDIA DB WARN] Falha ao persistir upload:', err.message);
  }
  return `/uploads/${file.filename}`;
}

async function getMediaFromDatabase(filename) {
  const safeName = path.basename(String(filename || ''));
  if (!safeName || safeName.startsWith('.')) return null;

  const row = await dbGet(`SELECT filename, mime_type, data_base64 FROM media_files WHERE filename = ?`, [safeName]);
  if (!row || !row.data_base64) return null;

  const buffer = Buffer.from(row.data_base64, 'base64');

  // Recria no cache em disco para próximas requisições serem instantâneas
  try {
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    fs.writeFileSync(path.join(uploadDir, safeName), buffer);
  } catch {}

  return {
    mimeType: row.mime_type || getMimeFromFilename(safeName),
    buffer
  };
}

async function deleteMediaByUrl(imgUrl) {
  if (typeof imgUrl !== 'string' || !imgUrl.startsWith('/uploads/')) return;
  const safeName = path.basename(imgUrl);

  try {
    const fullPath = path.join(uploadDir, safeName);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch {}

  try {
    await dbRun(`DELETE FROM media_files WHERE filename = ?`, [safeName]);
  } catch {}
}

module.exports = {
  uploadDir,
  saveMediaBuffer,
  persistUploadedDiskFile,
  getMediaFromDatabase,
  deleteMediaByUrl
};
