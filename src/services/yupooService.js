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

const crypto = require('crypto');

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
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
  return title.slice(0, 140);
}

/**
 * Analisa o título bruto do Yupoo e extrai:
 * - Time / Seleção
 * - Ano / Temporada (ex: 26/27, 2026, 1998)
 * - Uniforme (Camisa 1, Camisa 2, Camisa 3, Edição Especial, Goleiro, Treino)
 * - Tipo / Modelo (Jogador, Torcedor, Feminino, Basquete/NBA, Retrô, Manga Longa, Corta-Vento, Casaco, Moletom, Agasalho, Polo, Infantil, Shorts)
 */
function parseJerseyMetadata(rawTitle, defaultModel = 'auto') {
  const original = cleanAlbumTitle(rawTitle);
  const forced = String(defaultModel || 'auto').trim();

  // 1. Detecta tipo de peça e atributos especiais (ou usa o modelo forçado pelo admin)
  const isWindbreaker =
    forced === 'Corta-Vento' || /\b(windbreaker|windrunner|corta[\s-]*vento|anorak)\b/i.test(original);
  const isTracksuit =
    forced === 'Agasalho' || /\b(tracksuit|training\s*suit|agasalho|conjunto\s*treino)\b/i.test(original);
  const isHoodie =
    forced === 'Moletom' || /\b(hoodie|sweatshirt|pullover|fleece|moletom)\b/i.test(original);
  const isJacket =
    !isWindbreaker &&
    !isTracksuit &&
    (forced === 'Casaco' || /\b(jacket|coat|casaco|jaqueta|anthem\s*jacket|zip[\s-]*up|blusa\s*de\s*frio)\b/i.test(original));
  const isPolo = forced === 'Polo' || /\b(polo)\b/i.test(original);
  const isShorts =
    !isTracksuit && (forced === 'Shorts' || /\b(shorts?|bermuda|cal[çc][ãa]o)\b/i.test(original));
  const isKids =
    forced === 'Infantil' || /\b(kids?|child(ren)?|youth|infantil|baby)\b/i.test(original);
  const isKit = !isTracksuit && /\b(kit|set|conjunto)\b/i.test(original);
  const isLongSleeve =
    forced === 'Manga Longa' || /\b(long\s*sleeve|manga\s*longa|manga\s*comprida|l\/s|\bls\b)\b/i.test(original);
  const isRetro =
    forced === 'Retrô' || /\b(retr[ôo]|vintage|classic)\b/i.test(original);
  const isWomen =
    forced === 'Feminino' || /\b(wom[ae]n'?s?|female|ladies|lady|feminina|feminino|babylook)\b/i.test(original);
  const isBasketball =
    forced === 'Basquete' ||
    /\b(nba|basketball|basquete|swingman|city\s*edition|icon\s*edition|statement\s*edition|regata)\b/i.test(original);

  // 2. Detecta Modelo Principal
  let model = 'Torcedor';
  if (isWindbreaker) {
    model = 'Corta-Vento';
  } else if (isTracksuit) {
    model = 'Agasalho';
  } else if (isHoodie) {
    model = 'Moletom';
  } else if (isJacket) {
    model = 'Casaco';
  } else if (isBasketball) {
    model = 'Basquete / NBA';
  } else if (isWomen) {
    model = 'Feminino';
  } else if (isKids) {
    model = 'Infantil';
  } else if (/\b(player(\s*version)?|authentic|match(\s*issue)?|jogador|pro\s*version)\b/i.test(original) || forced === 'Jogador') {
    model = 'Jogador';
  } else if (isRetro) {
    model = 'Retrô';
  } else if (/\b(fan(s)?(\s*version)?|stadium|torcedor|replica)\b/i.test(original) || forced === 'Torcedor') {
    model = 'Torcedor';
  }

  // 3. Detecta Uniforme: Camisa 1, 2, 3, Edição Especial, Goleiro, Treino
  let edition = '';
  if (
    /\b(special(\s*edition)?|limited|anniversary|commemorative|edi[çc][ãa]o\s*especial|especial|all\s*black|blackout|dragon|chinese\s*new\s*year|pre[\s-]*match|fourth|4th|quarta)\b/i.test(
      original
    )
  ) {
    edition = 'Edição Especial';
  } else if (/\b(third|3rd|terceira|camisa\s*3|uniforme\s*3|iii)\b/i.test(original)) {
    edition = 'Camisa 3';
  } else if (/\b(away|2nd|reserva|visitante|camisa\s*2|uniforme\s*2|ii)\b/i.test(original)) {
    edition = 'Camisa 2';
  } else if (/\b(home|1st|titular|principal|camisa\s*1|uniforme\s*1)\b/i.test(original)) {
    edition = 'Camisa 1';
  } else if (/\b(goalkeeper|gk|goleiro)\b/i.test(original)) {
    edition = 'Goleiro';
  } else if (/\b(training|treino)\b/i.test(original)) {
    edition = 'Treino';
  }

  // 4. Detecta Ano / Temporada (ex: 2025/2026, 25/26, 26-27, 2026, 1980)
  let year = '';
  const seasonMatch = original.match(/\b((?:19|20)?\d{2})\s*[\/\-]\s*((?:19|20)?\d{2})\b/);
  if (seasonMatch) {
    const y1 = seasonMatch[1].length === 4 ? seasonMatch[1].slice(2) : seasonMatch[1];
    const y2 = seasonMatch[2].length === 4 ? seasonMatch[2].slice(2) : seasonMatch[2];
    year = `${y1}/${y2}`;
  } else {
    const singleYearMatch = original.match(/\b(19[5-9]\d|20[0-3]\d)\b/);
    if (singleYearMatch) {
      year = singleYearMatch[1];
    }
  }

  // 5. Limpa o Nome do Time removendo tags de tamanho, ano, tipo e termos em inglês
  let team = original
    .replace(/\b((?:19|20)?\d{2})\s*[\/\-]\s*((?:19|20)?\d{2})\b/g, ' ')
    .replace(/\b(19[5-9]\d|20[0-3]\d)\b/g, ' ')
    .replace(/\b(X?S|M|L|X{1,4}L|[2-5]XL|P|G|GG|XG)\s*[-–~\/]\s*(X?S|M|L|X{1,4}L|[2-5]XL|P|G|GG|XG)\b/gi, ' ')
    .replace(/\b(16|18|20|22|24|26|28)\s*[-–~\/]\s*(16|18|20|22|24|26|28)\b/gi, ' ')
    .replace(/\b(player(\s*version)?|fan(s)?(\s*version)?|authentic|stadium|match(\s*issue)?|pro\s*version|thai\s*quality|aaa\+?)\b/gi, ' ')
    .replace(/\b(home|away|third|fourth|1st|2nd|3rd|4th|special(\s*edition)?|limited|anniversary|commemorative|pre[\s-]*match|training|goalkeeper|gk)\b/gi, ' ')
    .replace(/\b(wom[ae]n'?s?|female|ladies|lady|feminina|feminino|babylook|kids?|child(ren)?|youth|infantil|baby)\b/gi, ' ')
    .replace(/\b(windbreaker|windrunner|corta[\s-]*vento|anorak|tracksuit|training\s*suit|agasalho|hoodie|sweatshirt|pullover|fleece|moletom|anthem\s*jacket|jacket|coat|casaco|jaqueta|polo)\b/gi, ' ')
    .replace(/\b(nba|basketball|basquete|swingman|city\s*edition|icon\s*edition|statement\s*edition|regata)\b/gi, ' ')
    .replace(/\b(retro|retr[ôo]|vintage|classic|long\s*sleeve|short\s*sleeve|manga\s*longa|manga\s*comprida|l\/s|\bls\b|jersey|jerseys|shirt|t-?shirt|soccer|football|shorts?|bermuda|kit|set|camisa|jogador|torcedor|edi[çc][ãa]o\s*especial)\b/gi, ' ')
    .replace(/[|•()\[\]_,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!team || team.length < 2) {
    team = original.slice(0, 60);
  }

  // Capitalização limpa do nome do time
  team = team
    .split(' ')
    .map((w) => {
      if (['da', 'de', 'do', 'dos', 'das', 'e', 'del', 'la'].includes(w.toLowerCase())) return w.toLowerCase();
      if (/^[A-Z]{2,4}$/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');

  // 6. Monta nome profissional padronizado em PT-BR
  let prefix = 'Camisa';
  if (isWindbreaker) {
    prefix = 'Corta-Vento';
  } else if (isTracksuit) {
    prefix = 'Agasalho';
  } else if (isHoodie) {
    prefix = 'Moletom';
  } else if (isJacket) {
    prefix = 'Casaco';
  } else if (isPolo) {
    prefix = 'Camisa Polo';
  } else if (isShorts && !isKit) {
    prefix = isRetro ? 'Shorts Retrô' : 'Shorts';
  } else if (isBasketball) {
    prefix = isRetro ? 'Regata Basquete Retrô' : 'Regata Basquete';
  } else if (isKit) {
    prefix = isKids ? 'Kit Infantil' : 'Kit';
  } else if (edition === 'Camisa 1' || edition === 'Camisa 2' || edition === 'Camisa 3') {
    prefix = edition;
  }

  const nameParts = [prefix, team];
  if (year) nameParts.push(year);
  if (isRetro && !prefix.includes('Retrô')) nameParts.push('Retrô');
  if (isLongSleeve) nameParts.push('Manga Longa');
  if (edition && !prefix.startsWith('Camisa 1') && !prefix.startsWith('Camisa 2') && !prefix.startsWith('Camisa 3')) {
    if (isShorts && edition.startsWith('Camisa ')) {
      nameParts.push(edition.replace('Camisa', 'Uniforme'));
    } else {
      nameParts.push(edition);
    }
  }

  // Sufixo de modelo entre parênteses quando relevante
  const isOuterwear = isWindbreaker || isTracksuit || isHoodie || isJacket;
  if (isWomen && !nameParts.join(' ').includes('Feminino')) {
    nameParts.push('(Feminino)');
  } else if (isKids && !prefix.includes('Infantil')) {
    nameParts.push('(Infantil)');
  } else if (!isOuterwear && !isShorts && !isBasketball && !isPolo) {
    if (model === 'Jogador' || model === 'Torcedor') {
      nameParts.push(`(${model})`);
    }
  }

  const formattedName = nameParts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 140);

  const descParts = [`Time: ${team}`];
  if (year) descParts.push(`Ano/Temporada: ${year}`);
  if (edition) descParts.push(`Uniforme: ${edition}`);
  descParts.push(`Modelo: ${model}${isLongSleeve ? ' • Manga Longa' : ''}${isRetro && model !== 'Retrô' ? ' • Retrô' : ''}`);
  const formattedDescription = `${descParts.join(' | ')} • Qualidade premium com acabamento oficial.`;

  // 7. Categoria sugerida automaticamente para separar Shorts, Feminino, Corta-Vento, Casacos, NBA, etc.
  let suggestedCategory = 'Camisas de futebol';
  if (isShorts && !isKit) {
    suggestedCategory = 'Shorts e Bermudas';
  } else if (isWindbreaker) {
    suggestedCategory = 'Corta-Vento';
  } else if (isJacket || isHoodie || isTracksuit) {
    suggestedCategory = 'Casacos e Agasalhos';
  } else if (isBasketball) {
    suggestedCategory = 'NBA';
  } else if (isWomen) {
    suggestedCategory = 'Feminino';
  } else if (isKids) {
    suggestedCategory = 'Camisas infantis';
  } else if (isKit) {
    suggestedCategory = 'Kits camisa e bermuda';
  } else if (isLongSleeve) {
    suggestedCategory = 'Manga longa';
  } else if (isRetro) {
    suggestedCategory = 'Camisas retrô';
  }

  return {
    originalTitle: original,
    team,
    year,
    edition: edition || 'Padrão',
    model,
    suggestedCategory,
    formattedName,
    formattedDescription
  };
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

async function downloadYupooImage(imageUrl, uploadDir, seenHashes = null) {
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

  // Deduplica por conteúdo real (SHA-256) para nunca salvar a mesma foto 2 vezes
  if (seenHashes) {
    const hash = crypto.createHash('sha256').update(buffer).digest('hex');
    if (seenHashes.has(hash)) {
      return null;
    }
    seenHashes.add(hash);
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

async function scrapeYupooAlbum(albumUrl, uploadDir, maxPhotos = 25, defaultModel = 'auto') {
  const { html } = await fetchHtml(albumUrl);
  const { title, imageUrls } = extractAlbumDataFromHtml(html, maxPhotos);

  if (imageUrls.length === 0) {
    throw new Error(`Nenhuma foto encontrada no álbum "${title}".`);
  }

  const localPaths = [];
  const seenHashes = new Set();
  for (const imgUrl of imageUrls) {
    try {
      const savedPath = await downloadYupooImage(imgUrl, uploadDir, seenHashes);
      if (savedPath) {
        localPaths.push(savedPath);
      }
    } catch {
      // Pula foto com erro e tenta a próxima
    }
  }

  if (localPaths.length === 0) {
    throw new Error(`Não foi possível baixar as fotos do álbum "${title}".`);
  }

  const meta = parseJerseyMetadata(title, defaultModel);

  return {
    title: meta.formattedName,
    description: meta.formattedDescription,
    suggestedCategory: meta.suggestedCategory,
    meta,
    images: localPaths
  };
}

module.exports = {
  assertValidYupooUrl,
  parseJerseyMetadata,
  extractAlbumDataFromHtml,
  resolveAlbumUrls,
  scrapeYupooAlbum,
  sleep
};
