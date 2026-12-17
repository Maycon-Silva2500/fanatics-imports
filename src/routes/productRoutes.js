/**
 * FANATICS IMPORTS — API REST DE CATÁLOGO, PRODUTOS E UPLOAD DE FOTOS
 * Desenvolvido por Maycon Silva
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { dbRun, dbGet, dbAll, runInTransaction, generateDefaultSvg } = require('../config/db');
const { verifyAdminToken } = require('../middlewares/authMiddleware');
const { resolveAlbumUrls, scrapeYupooAlbum, parseJerseyMetadata, sleep } = require('../services/yupooService');
const { persistUploadedDiskFile, deleteMediaByUrl } = require('../services/mediaService');
const { appendSizeChartImage, getSizeChartUrlForProduct } = require('../services/sizeChartService');

const router = express.Router();

// Configuração de Upload Real de Fotos em public/uploads/
const uploadDir = path.join(__dirname, '../../public/uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeBase = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 30) || 'produto';
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e5)}-${safeBase}${ext}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Formato inválido. Envie apenas imagens JPG, PNG ou WEBP.'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } // 5 MB por foto
});

const KIDS_SIZES = ['16', '18', '20', '22', '24', '26', '28'];

function isKidsProduct(name, category, sizes = []) {
  const cat = String(category || '').toLowerCase();
  const nm = String(name || '').toLowerCase();
  const hasInfantilTag = Array.isArray(sizes) && sizes.some((s) => String(s).toLowerCase() === 'infantil');
  return cat.includes('infantil') || /\b(infantil|kids?|crian[çc]a)\b/i.test(nm) || hasInfantilTag;
}

function formatProductRow(row) {
  if (!row) return null;
  let parsedSizes = ['P', 'M', 'G', 'GG'];
  let parsedImages = [row.image];

  try {
    parsedSizes = JSON.parse(row.sizes);
  } catch {}

  if (!Array.isArray(parsedSizes) || parsedSizes.length === 0) {
    parsedSizes = ['P', 'M', 'G', 'GG'];
  }

  // Se for produto infantil sem numeração infantil cadastrada (ex: salvo com P/M/G/GG ou "Infantil"),
  // exibe automaticamente os números infantis oficiais (16 ao 28).
  if (isKidsProduct(row.name, row.category, parsedSizes)) {
    const hasNumericKids = parsedSizes.some((s) => /^(16|18|20|22|24|26|28)$/.test(String(s).trim()));
    if (!hasNumericKids) {
      parsedSizes = [...KIDS_SIZES];
    }
  }

  try {
    parsedImages = JSON.parse(row.images);
    if (!Array.isArray(parsedImages) || parsedImages.length === 0) {
      parsedImages = [row.image];
    }
  } catch {}

  const productMeta = {
    name: row.name,
    category: row.category,
    description: row.description || ''
  };

  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    category: row.category,
    image: row.image,
    images: parsedImages,
    sizeChartImage: getSizeChartUrlForProduct(productMeta),
    price: Number(row.price),
    promoPrice: row.promo_price !== null ? Number(row.promo_price) : null,
    sizes: parsedSizes,
    available: Boolean(row.available),
    customizable: Boolean(row.customizable),
    stock: Number(row.stock),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function parseBooleanFlag(val, defaultVal = 1) {
  if (val === undefined || val === null) return defaultVal;
  if (val === true || val === 'true' || val === '1' || val === 1 || val === 'on') return 1;
  return 0;
}

function parseSizesInput(sizesInput) {
  if (!sizesInput) return ['P', 'M', 'G', 'GG'];
  if (Array.isArray(sizesInput)) return sizesInput;
  try {
    const parsed = JSON.parse(sizesInput);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {}
  const list = String(sizesInput)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : ['P', 'M', 'G', 'GG'];
}

// GET /api/categories — Lista as categorias da loja
router.get('/categories', async (req, res) => {
  try {
    const categories = await dbAll(`SELECT id, name, slug, active FROM categories WHERE active = 1 ORDER BY id ASC`);
    res.json(categories);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao listar categorias.' });
  }
});

// GET /api/products — Lista produtos com suporte a filtros
router.get('/products', async (req, res) => {
  try {
    const { category, search } = req.query;
    let sql = `SELECT * FROM products WHERE 1=1`;
    const params = [];

    if (category && category !== 'Todas') {
      sql += ` AND category = ?`;
      params.push(category);
    }

    if (search && search.trim() !== '') {
      sql += ` AND (LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(category) LIKE ?)`;
      const term = `%${search.trim().toLowerCase()}%`;
      params.push(term, term, term);
    }

    sql += ` ORDER BY id DESC`;
    const rows = await dbAll(sql, params);
    res.json(rows.map(formatProductRow));
  } catch (err) {
    console.error('[ERRO GET /api/products]:', err);
    res.status(500).json({ error: 'Erro ao buscar produtos.' });
  }
});

// GET /api/products/:id — Detalhes de um produto específico
router.get('/products/:id', async (req, res) => {
  try {
    const row = await dbGet(`SELECT * FROM products WHERE id = ?`, [req.params.id]);
    if (!row) return res.status(404).json({ error: 'Produto não encontrado.' });
    res.json(formatProductRow(row));
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar detalhes do produto.' });
  }
});

// POST /api/products — Cadastrar novo produto (Protegido)
router.post('/products', verifyAdminToken, upload.array('photos', 20), async (req, res) => {
  try {
    const { name, description, category, price, promoPrice, sizes, available, customizable, stock, imageUrl } = req.body;

    if (!name || !category || !price) {
      return res.status(400).json({ error: 'Nome, categoria e preço são obrigatórios.' });
    }

    const numericPrice = parseFloat(price);
    if (isNaN(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({ error: 'Informe um preço válido maior que zero.' });
    }

    const numericPromo =
      promoPrice !== undefined && promoPrice !== '' && promoPrice !== 'null' ? parseFloat(promoPrice) : null;

    const uploadedUrls = [];
    for (const file of req.files || []) {
      const url = await persistUploadedDiskFile(file);
      if (url) uploadedUrls.push(url);
    }
    if (imageUrl && imageUrl.trim() !== '') {
      uploadedUrls.push(imageUrl.trim());
    }

    const finalImages =
      uploadedUrls.length > 0
        ? uploadedUrls
        : [generateDefaultSvg('#161616', '#00E676', name.slice(0, 12).toUpperCase())];

    const parsedSizes = parseSizesInput(sizes);
    const isAvailable = parseBooleanFlag(available, 1);
    const isCustomizable = parseBooleanFlag(customizable, 1);
    const numericStock = Math.max(0, parseInt(stock, 10) || 0);

    const result = await dbRun(
      `INSERT INTO products (name, description, category, image, images, price, promo_price, sizes, available, customizable, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        name.trim(),
        (description || '').trim(),
        category.trim(),
        finalImages[0],
        JSON.stringify(finalImages),
        numericPrice,
        numericPromo && numericPromo > 0 ? numericPromo : null,
        JSON.stringify(parsedSizes),
        isAvailable,
        isCustomizable,
        numericStock
      ]
    );

    const created = await dbGet(`SELECT * FROM products WHERE id = ?`, [result.id]);
    res.status(201).json({
      message: 'Produto cadastrado com sucesso!',
      product: formatProductRow(created)
    });
  } catch (err) {
    console.error('[ERRO POST /api/products]:', err);
    res.status(500).json({ error: err.message || 'Erro ao cadastrar produto.' });
  }
});

// PUT /api/products/:id — Editar produto existente (Protegido)
router.put('/products/:id', verifyAdminToken, upload.array('photos', 20), async (req, res) => {
  try {
    const existing = await dbGet(`SELECT * FROM products WHERE id = ?`, [req.params.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Produto não encontrado.' });
    }

    const { name, description, category, price, promoPrice, sizes, available, customizable, stock, imageUrl, replacePhotos } =
      req.body;

    const numericPrice = price !== undefined ? parseFloat(price) : existing.price;
    const numericPromo =
      promoPrice === '' || promoPrice === 'null'
        ? null
        : promoPrice !== undefined
        ? parseFloat(promoPrice)
        : existing.promo_price;

    let currentImages = [];
    try {
      currentImages = JSON.parse(existing.images);
    } catch {
      currentImages = [existing.image];
    }

    const newUploadedUrls = [];
    for (const file of req.files || []) {
      const url = await persistUploadedDiskFile(file);
      if (url) newUploadedUrls.push(url);
    }
    if (imageUrl && imageUrl.trim() !== '') {
      newUploadedUrls.push(imageUrl.trim());
    }

    let finalImages = currentImages;
    if (newUploadedUrls.length > 0) {
      finalImages = parseBooleanFlag(replacePhotos, 0) === 1 ? newUploadedUrls : [...newUploadedUrls, ...currentImages];
    }

    const parsedSizes = sizes !== undefined ? parseSizesInput(sizes) : JSON.parse(existing.sizes);
    const isAvailable = available !== undefined ? parseBooleanFlag(available, 1) : existing.available;
    const isCustomizable = customizable !== undefined ? parseBooleanFlag(customizable, 1) : existing.customizable;
    const numericStock = stock !== undefined ? Math.max(0, parseInt(stock, 10) || 0) : existing.stock;

    await dbRun(
      `UPDATE products
       SET name = ?, description = ?, category = ?, image = ?, images = ?, price = ?, promo_price = ?,
           sizes = ?, available = ?, customizable = ?, stock = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        name !== undefined ? name.trim() : existing.name,
        description !== undefined ? description.trim() : existing.description,
        category !== undefined ? category.trim() : existing.category,
        finalImages[0],
        JSON.stringify(finalImages),
        numericPrice,
        numericPromo && numericPromo > 0 ? numericPromo : null,
        JSON.stringify(parsedSizes),
        isAvailable,
        isCustomizable,
        numericStock,
        req.params.id
      ]
    );

    const updated = await dbGet(`SELECT * FROM products WHERE id = ?`, [req.params.id]);
    res.json({
      message: 'Produto atualizado com sucesso!',
      product: formatProductRow(updated)
    });
  } catch (err) {
    console.error('[ERRO PUT /api/products]:', err);
    res.status(500).json({ error: err.message || 'Erro ao atualizar produto.' });
  }
});

// PATCH /api/products/:id/cover — Define qual foto da galeria será a capa (frente)
router.patch('/products/:id/cover', verifyAdminToken, async (req, res) => {
  try {
    const existing = await dbGet(`SELECT * FROM products WHERE id = ?`, [req.params.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Produto não encontrado.' });
    }

    let imgs = [];
    try {
      imgs = JSON.parse(existing.images);
    } catch {
      imgs = [existing.image];
    }

    const index = parseInt(req.body.index, 10);
    if (isNaN(index) || index < 0 || index >= imgs.length) {
      return res.status(400).json({ error: 'Índice de foto inválido.' });
    }

    const [chosen] = imgs.splice(index, 1);
    const reordered = [chosen, ...imgs];

    await dbRun(
      `UPDATE products SET image = ?, images = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [reordered[0], JSON.stringify(reordered), req.params.id]
    );

    const updated = await dbGet(`SELECT * FROM products WHERE id = ?`, [req.params.id]);
    res.json({
      message: 'Foto de capa atualizada com sucesso!',
      product: formatProductRow(updated)
    });
  } catch (err) {
    console.error('[ERRO PATCH /api/products/:id/cover]:', err);
    res.status(500).json({ error: 'Erro ao trocar foto de capa.' });
  }
});

// DELETE /api/products/:id — Excluir produto (Protegido)
router.delete('/products/:id', verifyAdminToken, async (req, res) => {
  try {
    const existing = await dbGet(`SELECT * FROM products WHERE id = ?`, [req.params.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Produto não encontrado.' });
    }

    // Remove imagens locais e persistidas no banco
    try {
      const imgs = JSON.parse(existing.images);
      if (Array.isArray(imgs)) {
        for (const imgPath of imgs) {
          await deleteMediaByUrl(imgPath);
        }
      }
    } catch {}

    await dbRun(`DELETE FROM products WHERE id = ?`, [req.params.id]);
    res.json({ message: 'Produto excluído com sucesso!' });
  } catch (err) {
    console.error('[ERRO DELETE /api/products]:', err);
    res.status(500).json({ error: 'Erro ao excluir produto.' });
  }
});

// POST /api/products/bulk — Cadastro rápido em massa (múltiplas fotos ou CSV)
router.post('/products/bulk', verifyAdminToken, upload.array('photos', 50), async (req, res) => {
  try {
    let items = [];
    if (typeof req.body.items === 'string') {
      items = JSON.parse(req.body.items);
    } else if (Array.isArray(req.body.items)) {
      items = req.body.items;
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Nenhum produto enviado para cadastro em massa.' });
    }

    if (items.length > 100) {
      return res.status(400).json({ error: 'Envie no máximo 100 produtos por lote.' });
    }

    const uploadedFiles = req.files || [];
    const persistedUrls = [];
    for (const file of uploadedFiles) {
      persistedUrls.push(await persistUploadedDiskFile(file));
    }

    const createdIds = await runInTransaction(async () => {
      const ids = [];

      for (const raw of items) {
        const name = String(raw.name || '').trim();
        const category = String(raw.category || 'Camisas de futebol').trim();
        const numericPrice = parseFloat(String(raw.price || '').replace(',', '.'));

        if (!name || isNaN(numericPrice) || numericPrice <= 0) {
          throw new Error(`Produto inválido no lote ("${name || 'sem nome'}"). Verifique nome e preço.`);
        }

        const rawPromo = raw.promoPrice !== undefined && raw.promoPrice !== null && String(raw.promoPrice).trim() !== ''
          ? parseFloat(String(raw.promoPrice).replace(',', '.'))
          : null;
        const numericPromo = rawPromo && !isNaN(rawPromo) && rawPromo > 0 && rawPromo < numericPrice ? rawPromo : null;

        const parsedSizes = parseSizesInput(raw.sizes);
        const isAvailable = parseBooleanFlag(raw.available, 1);
        const isCustomizable = parseBooleanFlag(raw.customizable, 1);
        const numericStock = Math.max(0, parseInt(raw.stock, 10) || 10);
        const description = String(raw.description || '').trim();

        let finalImages = [];
        if (raw.fileIndex !== undefined && raw.fileIndex !== null && persistedUrls[raw.fileIndex]) {
          finalImages.push(persistedUrls[raw.fileIndex]);
        } else if (raw.imageUrl && String(raw.imageUrl).trim() !== '') {
          finalImages.push(String(raw.imageUrl).trim());
        } else {
          finalImages.push(generateDefaultSvg('#161616', '#00E676', name.slice(0, 12).toUpperCase()));
        }

        const result = await dbRun(
          `INSERT INTO products (name, description, category, image, images, price, promo_price, sizes, available, customizable, stock)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            name,
            description,
            category,
            finalImages[0],
            JSON.stringify(finalImages),
            numericPrice,
            numericPromo,
            JSON.stringify(parsedSizes),
            isAvailable,
            isCustomizable,
            numericStock
          ]
        );
        ids.push(result.id);
      }

      return ids;
    });

    res.status(201).json({
      message: `${createdIds.length} ${createdIds.length === 1 ? 'produto cadastrado' : 'produtos cadastrados'} com sucesso!`,
      createdCount: createdIds.length
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/bulk]:', err);
    res.status(400).json({ error: err.message || 'Erro ao cadastrar produtos em massa.' });
  }
});

// POST /api/products/import-yupoo — Importa álbuns/categorias do Yupoo baixando as fotos e formatando nome/modelo automaticamente
router.post('/products/import-yupoo', verifyAdminToken, async (req, res) => {
  try {
    const {
      urls,
      category,
      price,
      promoPrice,
      stock,
      sizes,
      customizable,
      maxAlbums,
      maxPhotosPerAlbum,
      defaultModel
    } = req.body;

    const numericPrice = parseFloat(String(price || '').replace(',', '.'));
    if (isNaN(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({ error: 'Informe um preço padrão válido maior que zero.' });
    }

    const rawPromo =
      promoPrice !== undefined && promoPrice !== null && String(promoPrice).trim() !== ''
        ? parseFloat(String(promoPrice).replace(',', '.'))
        : null;
    const numericPromo = rawPromo && !isNaN(rawPromo) && rawPromo > 0 && rawPromo < numericPrice ? rawPromo : null;

    const targetCategory = String(category || 'auto').trim();
    const numericStock = Math.max(0, parseInt(stock, 10) || 10);
    const parsedSizes = parseSizesInput(sizes);
    const isCustomizable = parseBooleanFlag(customizable, 1);
    const photosLimit = Math.min(Math.max(1, parseInt(maxPhotosPerAlbum, 10) || 25), 30);
    const albumsLimit = Math.min(Math.max(1, parseInt(maxAlbums, 10) || 10), 30);
    const allowedModels = [
      'auto',
      'Torcedor',
      'Jogador',
      'Feminino',
      'Basquete',
      'Retrô',
      'Manga Longa',
      'Corta-Vento',
      'Casaco',
      'Moletom',
      'Agasalho',
      'Polo',
      'Infantil',
      'Shorts'
    ];
    const modelPref = allowedModels.includes(defaultModel) ? defaultModel : 'auto';

    const albumUrls = await resolveAlbumUrls(urls, albumsLimit);

    const imported = [];
    const errors = [];

    for (let i = 0; i < albumUrls.length; i++) {
      const albumUrl = albumUrls[i];
      try {
        const album = await scrapeYupooAlbum(albumUrl, uploadDir, photosLimit, modelPref);

        // Se Categoria = Automática, usa a categoria detectada; e mesmo se outra aba foi selecionada,
        // redireciona automaticamente Casacos/Agasalhos, Corta-Vento e Shorts para suas abas dedicadas.
        const autoRedirectCategories = new Set(['Casacos e Agasalhos', 'Corta-Vento', 'Shorts e Bermudas']);
        let finalCategory = targetCategory;
        if (targetCategory === 'auto' || targetCategory === '') {
          finalCategory = album.suggestedCategory || 'Camisas de futebol';
        } else if (autoRedirectCategories.has(album.suggestedCategory)) {
          finalCategory = album.suggestedCategory;
        }

        // Garante que a aba/categoria exista ativa no banco de dados
        const slug = finalCategory
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const existingCat = await dbGet(`SELECT id FROM categories WHERE name = ? OR slug = ?`, [finalCategory, slug]);
        if (!existingCat && slug) {
          await dbRun(`INSERT INTO categories (name, slug, active) VALUES (?, ?, 1)`, [finalCategory, slug]);
        }

        const finalSizes =
          isKidsProduct(album.title, finalCategory, parsedSizes) || album.meta?.model === 'Infantil'
            ? KIDS_SIZES
            : parsedSizes;

        const result = await dbRun(
          `INSERT INTO products (name, description, category, image, images, price, promo_price, sizes, available, customizable, stock)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [
            album.title,
            album.description || 'Tecido respirável de alta performance com acabamento oficial.',
            finalCategory,
            album.images[0],
            JSON.stringify(album.images),
            numericPrice,
            numericPromo,
            JSON.stringify(finalSizes),
            isCustomizable,
            numericStock
          ]
        );

        imported.push({
          id: result.id,
          name: album.title,
          category: finalCategory,
          meta: album.meta,
          photosCount: album.images.length
        });
      } catch (albumErr) {
        errors.push({ url: albumUrl, error: albumErr.message });
      }

      if (i < albumUrls.length - 1) {
        await sleep(350);
      }
    }

    if (imported.length === 0) {
      return res.status(400).json({
        error: errors[0]?.error || 'Não foi possível importar nenhum álbum do Yupoo.',
        errors
      });
    }

    res.status(201).json({
      message: `${imported.length} ${imported.length === 1 ? 'produto importado' : 'produtos importados'} do Yupoo com sucesso!`,
      importedCount: imported.length,
      failedCount: errors.length,
      imported,
      errors
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/import-yupoo]:', err);
    res.status(400).json({ error: err.message || 'Erro ao importar álbuns do Yupoo.' });
  }
});

// POST /api/products/bulk-delete — Exclui vários produtos selecionados em massa (Protegido)
router.post('/products/bulk-delete', verifyAdminToken, async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((v) => parseInt(v, 10)).filter((n) => !isNaN(n) && n > 0))];

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Selecione pelo menos um produto para excluir.' });
    }

    const placeholders = ids.map(() => '?').join(',');
    const existingRows = await dbAll(`SELECT id, images FROM products WHERE id IN (${placeholders})`, ids);

    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Nenhum dos produtos selecionados foi encontrado.' });
    }

    // Remove imagens locais e persistidas no banco
    for (const row of existingRows) {
      try {
        const imgs = JSON.parse(row.images);
        if (Array.isArray(imgs)) {
          for (const imgPath of imgs) {
            await deleteMediaByUrl(imgPath);
          }
        }
      } catch {}
    }

    await dbRun(`DELETE FROM products WHERE id IN (${placeholders})`, ids);

    res.json({
      message: `${existingRows.length} ${existingRows.length === 1 ? 'produto excluído' : 'produtos excluídos'} com sucesso!`,
      deletedCount: existingRows.length
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/bulk-delete]:', err);
    res.status(500).json({ error: 'Erro ao excluir produtos em massa.' });
  }
});

// POST /api/products/bulk-category — Move vários produtos selecionados para outra categoria (Protegido)
router.post('/products/bulk-category', verifyAdminToken, async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((v) => parseInt(v, 10)).filter((n) => !isNaN(n) && n > 0))];
    const category = String(req.body.category || '').trim();

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Selecione pelo menos um produto.' });
    }
    if (!category) {
      return res.status(400).json({ error: 'Escolha a categoria de destino.' });
    }

    const placeholders = ids.map(() => '?').join(',');
    await dbRun(
      `UPDATE products SET category = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [category, ...ids]
    );

    res.json({
      message: `${ids.length} ${ids.length === 1 ? 'produto movido' : 'produtos movidos'} para "${category}"!`,
      updatedCount: ids.length
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/bulk-category]:', err);
    res.status(500).json({ error: 'Erro ao mover produtos de categoria.' });
  }
});

// POST /api/products/bulk-price — Atualiza preço e preço promocional em massa (Protegido)
router.post('/products/bulk-price', verifyAdminToken, async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((v) => parseInt(v, 10)).filter((n) => !isNaN(n) && n > 0))];
    const numericPrice = parseFloat(String(req.body.price || '').replace(',', '.'));
    const rawPromo =
      req.body.promoPrice !== undefined && req.body.promoPrice !== null && String(req.body.promoPrice).trim() !== ''
        ? parseFloat(String(req.body.promoPrice).replace(',', '.'))
        : null;

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Selecione pelo menos um produto.' });
    }
    if (isNaN(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({ error: 'Informe um preço válido maior que zero.' });
    }

    const numericPromo = rawPromo && !isNaN(rawPromo) && rawPromo > 0 && rawPromo < numericPrice ? rawPromo : null;
    const placeholders = ids.map(() => '?').join(',');

    await dbRun(
      `UPDATE products SET price = ?, promo_price = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [numericPrice, numericPromo, ...ids]
    );

    res.json({
      message: `Preço atualizado em ${ids.length} ${ids.length === 1 ? 'produto' : 'produtos'}!`,
      updatedCount: ids.length
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/bulk-price]:', err);
    res.status(500).json({ error: 'Erro ao atualizar preços em massa.' });
  }
});

// POST /api/products/bulk-clean-names — Reprocessa títulos antigos sujos do Yupoo e ajusta categoria (Protegido)
router.post('/products/bulk-clean-names', verifyAdminToken, async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((v) => parseInt(v, 10)).filter((n) => !isNaN(n) && n > 0))];
    if (ids.length === 0) {
      return res.status(400).json({ error: 'Selecione pelo menos um produto.' });
    }

    const placeholders = ids.map(() => '?').join(',');
    const rows = await dbAll(`SELECT id, name, category FROM products WHERE id IN (${placeholders})`, ids);
    let updatedCount = 0;

    for (const row of rows) {
      const meta = parseJerseyMetadata(row.name, 'auto');
      const newName = meta.formattedName || row.name;
      const autoMoveCats = new Set(['Casacos e Agasalhos', 'Corta-Vento', 'Shorts e Bermudas']);
      const newCategory = autoMoveCats.has(meta.suggestedCategory) ? meta.suggestedCategory : row.category;

      await dbRun(
        `UPDATE products SET name = ?, category = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [newName, newCategory, row.id]
      );
      updatedCount++;
    }

    res.json({
      message: `${updatedCount} ${updatedCount === 1 ? 'nome limpo' : 'nomes limpos'} com sucesso!`,
      updatedCount
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/bulk-clean-names]:', err);
    res.status(500).json({ error: 'Erro ao limpar nomes em massa.' });
  }
});

// POST /api/products/bulk-sizes — Atualiza tamanhos (ex: P, M, G, GG, 2XL, 3XL, 4XL) em massa (Protegido)
router.post('/products/bulk-sizes', verifyAdminToken, async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((v) => parseInt(v, 10)).filter((n) => !isNaN(n) && n > 0))];
    const parsedSizes = parseSizesInput(req.body.sizes);

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Selecione pelo menos um produto.' });
    }
    if (!parsedSizes || parsedSizes.length === 0) {
      return res.status(400).json({ error: 'Informe pelo menos um tamanho válido.' });
    }

    const placeholders = ids.map(() => '?').join(',');
    await dbRun(
      `UPDATE products SET sizes = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [JSON.stringify(parsedSizes), ...ids]
    );

    res.json({
      message: `Tamanhos atualizados em ${ids.length} ${ids.length === 1 ? 'produto' : 'produtos'} (${parsedSizes.join(', ')})!`,
      updatedCount: ids.length
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/bulk-sizes]:', err);
    res.status(500).json({ error: 'Erro ao atualizar tamanhos em massa.' });
  }
});

// GET /api/products/:id/reviews — Lista avaliações aprovadas do produto
router.get('/products/:id/reviews', async (req, res) => {
  try {
    const productId = parseInt(req.params.id, 10);
    if (!productId) return res.status(400).json({ error: 'Produto inválido.' });

    const reviews = await dbAll(
      `SELECT id, customer_name as customerName, customer_city as customerCity, rating, comment, created_at as createdAt
       FROM product_reviews
       WHERE product_id = ? AND approved = 1
       ORDER BY id DESC`,
      [productId]
    );

    const count = reviews.length;
    const avg = count > 0 ? Number((reviews.reduce((sum, r) => sum + Number(r.rating || 5), 0) / count).toFixed(1)) : 0;

    res.json({ count, average: avg, reviews });
  } catch (err) {
    console.error('[ERRO GET /api/products/:id/reviews]:', err);
    res.status(500).json({ error: 'Erro ao carregar avaliações.' });
  }
});

// POST /api/products/:id/reviews — Envia avaliação do cliente (vai para moderação no admin)
router.post('/products/:id/reviews', async (req, res) => {
  try {
    const productId = parseInt(req.params.id, 10);
    const product = await dbGet(`SELECT id FROM products WHERE id = ?`, [productId]);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });

    const customerName = String(req.body.customerName || '').trim().slice(0, 60);
    const customerCity = String(req.body.customerCity || '').trim().slice(0, 50);
    const rating = Math.min(5, Math.max(1, parseInt(req.body.rating, 10) || 5));
    const comment = String(req.body.comment || '').trim().slice(0, 500);

    if (customerName.length < 2) {
      return res.status(400).json({ error: 'Informe seu nome para avaliar.' });
    }
    if (comment.length < 5) {
      return res.status(400).json({ error: 'Escreva um breve comentário sobre a peça.' });
    }

    await dbRun(
      `INSERT INTO product_reviews (product_id, customer_name, customer_city, rating, comment, approved)
       VALUES (?, ?, ?, ?, ?, 0)`,
      [productId, customerName, customerCity, rating, comment]
    );

    res.status(201).json({
      message: 'Avaliação enviada! Ela será publicada assim que for aprovada pela loja.'
    });
  } catch (err) {
    console.error('[ERRO POST /api/products/:id/reviews]:', err);
    res.status(500).json({ error: 'Erro ao enviar avaliação.' });
  }
});

module.exports = router;