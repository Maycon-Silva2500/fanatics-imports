/**
 * FANATICS IMPORTS — IMPORTADOR DE ÁLBUNS YUPOO (CAPA/FRENTE PRIMEIRO + VERSO)
 * Desenvolvido por Maycon Silva
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8'
};

function assertValidYupooUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error(`URL inválida: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas links HTTP/HTTPS são permitidos.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'yupoo.com' && !host.endsWith('.yupoo.com')) {
    throw new Error(`Apenas links oficiais do domínio yupoo.com são aceitos (recebido: ${host}).`);
  }
  return parsed;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function cleanAlbumTitle(rawTitle) {
  let title = decodeHtmlEntities(rawTitle)
    .replace(/\|\s*Yupoo.*$/i, '')
    .replace(/-\s*Yupoo.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title || title.length < 2) {
    title = 'Produto Importado Yupoo';
  }
  return title.slice(0, 120);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchHtml(url) {
  const parsed = assertValidYupooUrl(url);
  const res = await fetch(parsed.toString(), {
    headers: {
      ...DEFAULT_HEADERS,
      Referer: `${parsed.origin}/`
    },
    redirect: 'follow'
  });

  if (!res.ok) {
    throw new Error(`Não foi possível abrir o link Yupoo (HTTP ${res.status}).`);
  }

  const html = await res.text();
  if (/captcha|verify you are human|enter password|senha do álbum/i.test(html) && !html.includes('photo.yupoo.com')) {
    throw new Error('Este álbum exige senha ou verificação manual no Yupoo. Baixe as fotos manualmente e use o Upload em Massa.');
  }
  return { html, origin: parsed.origin };
}

function extractAlbumLinksFromHtml(html, origin, limit = 15) {
  const links = new Set();
  const regex = /href=["'](\/albums\/\d+[^"']*)["']/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const cleanPath = decodeHtmlEntities(match[1]);
    links.add(`${origin}${cleanPath}`);
    if (links.size >= limit) break;
  }
  return Array.from(links);
}

function normalizeYupooImageUrl(rawSrc) {
  if (!rawSrc) return null;
  let src = decodeHtmlEntities(rawSrc).trim();
  if (src.startsWith('//')) src = `https:${src}`;
  if (!src.startsWith('http://') && !src.startsWith('https://')) return null;

  try {
    const u = new URL(src);
    if (!u.hostname.toLowerCase().endsWith('yupoo.com')) return null;
    if (/avatar|logo|icon|default|placeholder/i.test(u.pathname)) return null;
    if (!/\.(jpe?g|png|webp)(\?|$)/i.test(u.pathname)) return null;
    // Converte miniaturas (small / square) para qualidade média/boa
    src = src.replace(/\/(small|square)\.(jpe?g|png|webp)/i, '/medium.$2');
    return src;
  } catch {
    return null;
  }
}

// Chave única da imagem no Yupoo (ignora diferença entre small/medium/big/square)
function getYupooImageKey(url) {
  try {
    const u = new URL(url);
    return u.pathname.replace(/\/(small|medium|big|square|raw)\.(jpe?g|png|webp)$/i, '').toLowerCase();
  } catch {
    return String(url || '').toLowerCase();
  }
}

function extractAlbumDataFromHtml(html, maxPhotos = 5) {
  // 1. Extrai título do álbum
  let title = '';
  const titlePatterns = [
    /<span[^>]*class=["'][^"']*showalbumheader__gallerytitle[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    /<h2[^>]*class=["'][^"']*showalbumheader__gallerytitle[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i,
    /<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i,
    /<title[^>]*>([\s\S]*?)<\/title>/i
  ];

  for (const rx of titlePatterns) {
    const m = html.match(rx);
    if (m && m[1]) {
      const stripped = m[1].replace(/<[^>]+>/g, '').trim();
      if (stripped) {
        title = cleanAlbumTitle(stripped);
        break;
      }
    }
  }

  // 2. Extrai a foto oficial de CAPA do álbum (normalmente a foto da FRENTE definida pelo fornecedor)
  let coverUrl = null;
  const coverPatterns = [
    /class=["'][^"']*showalbumheader__gallerycover[^"']*["'][\s\S]{0,600}?(?:data-origin-src|data-src|src)=["']([^"']+)["']/i,
    /<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i
  ];

  for (const rx of coverPatterns) {
    const m = html.match(rx);
    if (m && m[1]) {
      const normalized = normalizeYupooImageUrl(m[1]);
      if (normalized) {
        coverUrl = normalized;
        break;
      }
    }
  }

  // 3. Extrai todas as fotos da galeria do álbum na ordem do HTML (preservando metadados se houver)
  const galleryList = [];
  const seenKeys = new Set();

  const pushGalleryUrl = (rawUrl) => {
    const normalized = normalizeYupooImageUrl(rawUrl);
    if (!normalized) return;
    const key = getYupooImageKey(normalized);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      galleryList.push({ url: normalized, key });
    }
  };

  // Prioriza data-origin-src dentro da galeria principal
  let m;
  const originRx = /data-origin-src=["']([^"']+)["']/gi;
  while ((m = originRx.exec(html)) !== null) {
    pushGalleryUrl(m[1]);
  }
  if (galleryList.length === 0) {
    const srcRx = /data-src=["']([^"']+)["']/gi;
    while ((m = srcRx.exec(html)) !== null) {
      pushGalleryUrl(m[1]);
    }
  }
  if (galleryList.length === 0) {
    const rawPhotoRx = /https?:\/\/photo\.yupoo\.com\/[^\s"'<>]+?\.(?:jpe?g|png|webp)/gi;
    while ((m = rawPhotoRx.exec(html)) !== null) {
      pushGalleryUrl(m[0]);
    }
  }

  // 4. Ordenação inteligente: FRENTE (Capa) primeiro, VERSO em seguida!
  let orderedUrls = [];

  if (coverUrl) {
    const coverKey = getYupooImageKey(coverUrl);
    const coverIdx = galleryList.findIndex((item) => item.key === coverKey);

    if (coverIdx === galleryList.length - 1 && galleryList.length > 1) {
      // Muitos fornecedores sobem Frente -> Verso -> Detalhes e o Yupoo exibe do último para o primeiro.
      // Se a capa oficial é a ÚLTIMA da lista, invertemos a galeria para ficar: Frente (1ª), Verso (2ª), Detalhes...
      orderedUrls = [...galleryList].reverse().map((i) => i.url);
    } else if (coverIdx > 0) {
      // Coloca a foto de capa (frente) em 1º lugar e mantém as demais logo depois (incluindo o verso)
      const coverItem = galleryList[coverIdx];
      const remaining = galleryList.filter((_, idx) => idx !== coverIdx);
      orderedUrls = [coverItem.url, ...remaining.map((i) => i.url)];
    } else if (coverIdx === 0) {
      orderedUrls = galleryList.map((i) => i.url);
    } else {
      // Capa não apareceu na galeria: coloca a capa como 1ª foto e o resto em seguida
      orderedUrls = [coverUrl, ...galleryList.map((i) => i.url)];
    }
  } else {
    orderedUrls = galleryList.map((i) => i.url);
  }

  return {
    title: title || 'Produto Importado Yupoo',
    imageUrls: orderedUrls.slice(0, maxPhotos)
  };
}

async function downloadYupooImage(imageUrl, uploadDir) {
  const parsed = assertValidYupooUrl(imageUrl);
  const res = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': DEFAULT_HEADERS['User-Agent'],
      Referer: 'https://x.yupoo.com/',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    },
    redirect: 'follow'
  });

  if (!res.ok) {
    throw new Error(`Erro ao baixar imagem (HTTP ${res.status})`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let ext = '.jpg';
  if (contentType.includes('png')) ext = '.png';
  else if (contentType.includes('webp')) ext = '.webp';
  else if (!contentType.includes('jpeg') && !contentType.includes('jpg') && !contentType.includes('image/')) {
    throw new Error('Arquivo retornado não é uma imagem válida.');
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length < 1024) {
    throw new Error('Imagem vazia ou bloqueada.');
  }
  if (buffer.length > 6 * 1024 * 1024) {
    throw new Error('Imagem maior que o limite de 6MB.');
  }

  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const filename = `yupoo-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`;
  const fullPath = path.join(uploadDir, filename);
  fs.writeFileSync(fullPath, buffer);

  return `/uploads/${filename}`;
}

async function resolveAlbumUrls(rawUrlsInput, maxAlbums = 15) {
  const lines = Array.isArray(rawUrlsInput)
    ? rawUrlsInput
    : String(rawUrlsInput || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

  if (lines.length === 0) {
    throw new Error('Cole pelo menos um link de álbum ou categoria do Yupoo.');
  }

  const cap = Math.min(Math.max(1, parseInt(maxAlbums, 10) || 15), 30);
  const albumUrls = [];
  const seen = new Set();

  for (const line of lines) {
    if (albumUrls.length >= cap) break;
    const parsed = assertValidYupooUrl(line);

    if (/\/albums\/\d+/i.test(parsed.pathname)) {
      const full = parsed.toString();
      if (!seen.has(full)) {
        seen.add(full);
        albumUrls.push(full);
      }
    } else {
      const { html, origin } = await fetchHtml(parsed.toString());
      const extracted = extractAlbumLinksFromHtml(html, origin, cap - albumUrls.length);
      for (const link of extracted) {
        if (!seen.has(link) && albumUrls.length < cap) {
          seen.add(link);
          albumUrls.push(link);
        }
      }
    }
  }

  if (albumUrls.length === 0) {
    throw new Error('Nenhum álbum encontrado nos links informados. Tente colar o link direto de um álbum (/albums/...) ou de uma categoria.');
  }

  return albumUrls;
}

async function scrapeYupooAlbum(albumUrl, uploadDir, maxPhotos = 5) {
  const { html } = await fetchHtml(albumUrl);
  const { title, imageUrls } = extractAlbumDataFromHtml(html, maxPhotos);

  if (imageUrls.length === 0) {
    throw new Error(`Nenhuma foto encontrada no álbum "${title}".`);
  }

  const localPaths = [];
  for (const imgUrl of imageUrls) {
    try {
      const savedPath = await downloadYupooImage(imgUrl, uploadDir);
      localPaths.push(savedPath);
    } catch {
      // Pula foto com erro e tenta a próxima
    }
  }

  if (localPaths.length === 0) {
    throw new Error(`Não foi possível baixar as fotos do álbum "${title}".`);
  }

  return {
    title,
    images: localPaths
  };
}

module.exports = {
  assertValidYupooUrl,
  extractAlbumDataFromHtml,
  resolveAlbumUrls,
  scrapeYupooAlbum,
  sleep
};
