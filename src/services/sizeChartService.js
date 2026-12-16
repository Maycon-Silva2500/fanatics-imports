/**
 * FANATICS IMPORTS — GERADOR E SELETOR DE TABELAS DE MEDIDAS PERSONALIZADAS
 * Baseado nas medidas oficiais do fornecedor (minkang.x.yupoo.com/categories/3436273)
 * Desenvolvido por Maycon Silva
 */

const fs = require('fs');
const path = require('path');

const CHARTS_DIR = path.join(__dirname, '..', '..', 'public', 'img', 'medidas');

const SIZE_CHARTS = {
  torcedor: {
    filename: 'torcedor.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'CAMISA VERSÃO TORCEDOR',
    subtitle: 'Modelagem tradicional mais solta e confortável',
    columns: ['Tam.', 'Comp. (cm)', 'Larg. (cm)', 'Altura (cm)', 'Peso (kg)'],
    rows: [
      ['P (S)', '70', '48', '162–170', '50–62'],
      ['M (M)', '72', '50', '170–176', '62–78'],
      ['G (L)', '74', '52', '176–182', '78–83'],
      ['GG (XL)', '76', '54', '182–190', '83–90'],
      ['XG (2XL)', '78', '56', '190–195', '90–97'],
      ['2XG (3XL)', '80', '58', '192–197', '97–104'],
      ['3XG (4XL)', '82', '60', '197–200', '104–110']
    ],
    tip: 'Dica: compare a largura (axila a axila) com uma camisa sua favorita.'
  },
  jogador: {
    filename: 'jogador.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'CAMISA VERSÃO JOGADOR',
    subtitle: 'Modelagem Slim Fit (mais justa ao corpo — na dúvida, pegue 1 tamanho acima)',
    columns: ['Tam.', 'Comp. (cm)', 'Larg. (cm)', 'Altura (cm)', 'Peso (kg)'],
    rows: [
      ['P (S)', '68', '46', '160–170', '50–60'],
      ['M (M)', '70', '48', '170–175', '60–65'],
      ['G (L)', '72', '50', '175–180', '65–70'],
      ['GG (XL)', '74', '52', '180–185', '70–75'],
      ['XG (2XL)', '76', '54', '185–190', '75–85'],
      ['2XG (3XL)', '78', '56', '190–195', '85–90'],
      ['3XG (4XL)', '80', '58', '195–200', '95–100']
    ],
    tip: 'Dica: a versão Jogador tem corte atlético mais justo que a Torcedor.'
  },
  feminino: {
    filename: 'feminino.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'CAMISA FEMININA',
    subtitle: 'Modelagem acinturada (Baby Look) com caimento anatômico',
    columns: ['Tam.', 'Comp. (cm)', 'Larg. (cm)', 'Altura (cm)', 'Peso (kg)'],
    rows: [
      ['P (S)', '65', '44', '150–160', '45–55'],
      ['M (M)', '67', '46', '160–165', '50–60'],
      ['G (L)', '69', '48', '165–170', '60–70'],
      ['GG (XL)', '70', '49,5', '170–175', '65–75'],
      ['XG (2XL)', '71', '51', '175–178', '75–85']
    ],
    tip: 'Dica: caso prefira um caimento mais soltinho, escolha 1 tamanho maior.'
  },
  retro: {
    filename: 'retro.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'CAMISA RETRÔ CLÁSSICA',
    subtitle: 'Modelagem clássica histórica com caimento tradicional',
    columns: ['Tam.', 'Comp. (cm)', 'Larg. (cm)', 'Altura (cm)', 'Peso (kg)'],
    rows: [
      ['P (S)', '70', '48', '160–170', '50–60'],
      ['M (M)', '72', '50', '170–175', '60–65'],
      ['G (L)', '74', '52', '175–180', '65–70'],
      ['GG (XL)', '76', '54', '180–185', '70–75'],
      ['XG (2XL)', '78', '56', '185–190', '75–85'],
      ['2XG (3XL)', '80', '58', '190–195', '85–90'],
      ['3XG (4XL)', '82', '60', '195–200', '95–100']
    ],
    tip: 'Dica: corte fiel às camisas clássicas de época.'
  },
  nba: {
    filename: 'nba.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'REGATA NBA / BASQUETE',
    subtitle: 'Medidas oficiais de comprimento e circunferência do tórax',
    columns: ['Tam.', 'Comp. (cm)', 'Tórax (cm)', 'Altura (cm)', 'Peso (kg)'],
    rows: [
      ['P (S)', '72', '98', '160–170', '50–60'],
      ['M (M)', '74', '106', '168–175', '60–70'],
      ['G (L)', '77', '112', '172–180', '70–80'],
      ['GG (XL)', '79', '120', '178–185', '80–90'],
      ['XG (2XL)', '82', '130', '183–200', '90–110']
    ],
    tip: 'Dica: o tórax representa a volta completa (circunferência do peito).'
  },
  infantil: {
    filename: 'infantil.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'KIT INFANTIL (CAMISA + SHORTS)',
    subtitle: 'Tabela por numeração infantil, altura e faixa etária indicada',
    columns: ['Tam.', 'Camisa (C×L)', 'Shorts (cm)', 'Altura (cm)', 'Idade'],
    rows: [
      ['16', '43 × 32', '30', '95–105', '2–3 anos'],
      ['18', '47 × 34', '32', '105–115', '3–4 anos'],
      ['20', '50 × 36', '34', '115–125', '4–5 anos'],
      ['22', '53 × 38', '36', '125–135', '6–7 anos'],
      ['24', '56 × 40', '38', '135–145', '8–9 anos'],
      ['26', '58 × 42', '40', '145–155', '10–11 anos'],
      ['28', '61 × 44', '42', '155–165', '12–13 anos']
    ],
    tip: 'Dica: crianças crescem rápido — na dúvida entre 2 tamanhos, escolha o maior.'
  },
  casaco: {
    filename: 'casaco.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'CASACOS, AGASALHOS & CORTA-VENTO',
    subtitle: 'Medidas de jaquetas, moletons, corta-ventos e conjuntos de frio',
    columns: ['Tam.', 'Blusa (cm)', 'Tórax (cm)', 'Calça (cm)', 'Altura / Peso'],
    rows: [
      ['P (S)', '69', '100', '98,5', '155–170 / 55–65kg'],
      ['M (M)', '71', '104', '101', '165–175 / 60–75kg'],
      ['G (L)', '73', '108', '103,5', '170–185 / 70–85kg'],
      ['GG (XL)', '75', '112', '106', '180–195 / 80–100kg'],
      ['XG (2XL)', '77', '116', '108,5', '195–210 / 95–115kg']
    ],
    tip: 'Dica: se for usar com blusa grossa por baixo, considere 1 tamanho acima.'
  },
  polo: {
    filename: 'polo.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'CAMISA POLO ESPORTIVA',
    subtitle: 'Medidas oficiais de comprimento, largura e manga',
    columns: ['Tam.', 'Comp. (cm)', 'Larg. (cm)', 'Manga (cm)', 'Altura / Peso'],
    rows: [
      ['P (S)', '70,5', '50', '36', '160–170 / 55–60kg'],
      ['M (M)', '72,5', '52', '37,5', '165–175 / 60–65kg'],
      ['G (L)', '74,5', '54', '39', '175–180 / 65–70kg'],
      ['GG (XL)', '76,5', '56', '40,5', '180–185 / 70–75kg'],
      ['XG (2XL)', '78,5', '58', '42', '185–190 / 75–80kg']
    ],
    tip: 'Dica: modelagem casual esportiva com ótimo caimento.'
  },
  shorts: {
    filename: 'shorts.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'SHORTS & BERMUDAS',
    subtitle: 'Medidas de comprimento, cintura (sem esticar) e quadril',
    columns: ['Tam.', 'Comp. (cm)', 'Cintura (cm)', 'Quadril (cm)', 'Altura / Peso'],
    rows: [
      ['P (S)', '48', '32', '56', '160–170 / 55–60kg'],
      ['M (M)', '50', '33,5', '58', '165–175 / 60–65kg'],
      ['G (L)', '52', '35', '60', '175–180 / 65–70kg'],
      ['GG (XL)', '54', '36,5', '62', '180–185 / 70–75kg'],
      ['XG (2XL)', '56', '38', '64', '185–190 / 75–80kg']
    ],
    tip: 'Dica: cintura com elástico flexível e cordão de ajuste interno.'
  },
  kit_treino: {
    filename: 'kit_treino.svg',
    badge: 'GUIA OFICIAL DE MEDIDAS',
    title: 'KIT TREINO (CAMISA + SHORTS)',
    subtitle: 'Medidas do conjunto esportivo completo (camisa e shorts)',
    columns: ['Tam.', 'Camisa (C×L)', 'Shorts (cm)', 'Altura (cm)', 'Peso (kg)'],
    rows: [
      ['P (S)', '68 × 51', '48', '160–170', '55–60'],
      ['M (M)', '70 × 53', '50', '165–175', '60–65'],
      ['G (L)', '72 × 55', '52', '175–180', '65–70'],
      ['GG (XL)', '74 × 57', '54', '180–185', '70–75'],
      ['XG (2XL)', '76 × 59', '56', '185–190', '75–80']
    ],
    tip: 'Dica: conjunto leve e respirável ideal para jogo e dia a dia.'
  }
};

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSizeChartSvg(chart) {
  const width = 1000;
  const height = 1000;
  const colX = [115, 300, 480, 665, 855];
  const tableTop = 278;
  const headerH = 64;
  const rowCount = chart.rows.length;
  const rowH = rowCount <= 5 ? 82 : 66;
  const tableBottom = tableTop + headerH + rowCount * rowH;

  const headerCells = chart.columns
    .map(
      (col, idx) =>
        `<text x="${colX[idx]}" y="${tableTop + 40}" fill="#000000" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="800" text-anchor="middle">${escXml(col)}</text>`
    )
    .join('\n');

  const rowsXml = chart.rows
    .map((row, rIdx) => {
      const y = tableTop + headerH + rIdx * rowH;
      const bg = rIdx % 2 === 0 ? '#141414' : '#1b1b1b';
      const cells = row
        .map((val, cIdx) => {
          const isSizeCol = cIdx === 0;
          const fill = isSizeCol ? '#00E676' : '#F2F2F2';
          const weight = isSizeCol ? '800' : '600';
          const fSize = val.length > 14 ? 19 : isSizeCol ? 23 : 22;
          return `<text x="${colX[cIdx]}" y="${y + Math.round(rowH * 0.6)}" fill="${fill}" font-family="Arial, Helvetica, sans-serif" font-size="${fSize}" font-weight="${weight}" text-anchor="middle">${escXml(val)}</text>`;
        })
        .join('\n');
      return `
        <rect x="40" y="${y}" width="920" height="${rowH}" fill="${bg}" />
        <line x1="40" y1="${y + rowH}" x2="960" y2="${y + rowH}" stroke="#2A2A2A" stroke-width="1.5" />
        ${cells}
      `;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0A0A0A" />
      <stop offset="100%" stop-color="#141816" />
    </linearGradient>
    <linearGradient id="greenGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#00E676" />
      <stop offset="100%" stop-color="#00C853" />
    </linearGradient>
  </defs>

  <!-- Fundo -->
  <rect width="${width}" height="${height}" fill="url(#bgGrad)" />
  <rect x="16" y="16" width="968" height="968" rx="28" fill="none" stroke="#242A26" stroke-width="2" />

  <!-- Topo: Marca Fanatics Imports -->
  <rect x="44" y="44" width="58" height="58" rx="12" fill="url(#greenGrad)" />
  <text x="73" y="84" fill="#000000" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="900" text-anchor="middle">FI</text>
  <text x="118" y="72" fill="#FFFFFF" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="900" letter-spacing="1.5">FANATICS <tspan fill="#00E676">IMPORTS</tspan></text>
  <text x="118" y="96" fill="#9CA3AF" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="600">@FANATICS.IMPORTS_OFC</text>

  <!-- Selo superior direito -->
  <rect x="690" y="50" width="266" height="42" rx="21" fill="rgba(0,230,118,0.14)" stroke="#00E676" stroke-width="1.5" />
  <text x="823" y="77" fill="#00E676" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="800" text-anchor="middle" letter-spacing="0.8">${escXml(chart.badge)}</text>

  <!-- Título da Tabela -->
  <text x="500" y="182" fill="#FFFFFF" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="900" text-anchor="middle" letter-spacing="0.5">${escXml(chart.title)}</text>
  <text x="500" y="222" fill="#B0B8B4" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="500" text-anchor="middle">${escXml(chart.subtitle)}</text>
  <rect x="410" y="242" width="180" height="4" rx="2" fill="url(#greenGrad)" />

  <!-- Tabela -->
  <rect x="40" y="${tableTop}" width="920" height="${headerH}" rx="12" fill="url(#greenGrad)" />
  <rect x="40" y="${tableTop + headerH - 12}" width="920" height="12" fill="url(#greenGrad)" />
  ${headerCells}
  ${rowsXml}
  <rect x="40" y="${tableTop}" width="920" height="${tableBottom - tableTop}" rx="12" fill="none" stroke="#00E676" stroke-width="2" />

  <!-- Dica & Aviso no Rodapé -->
  <rect x="40" y="${Math.max(tableBottom + 24, 832)}" width="920" height="62" rx="12" fill="#131916" stroke="#23382C" stroke-width="1.5" />
  <text x="500" y="${Math.max(tableBottom + 62, 870)}" fill="#D1FAE5" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="600" text-anchor="middle">${escXml(chart.tip)}</text>

  <text x="500" y="948" fill="#8A948E" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="600" text-anchor="middle">Medidas aproximadas em centímetros • Pode haver variação normal de 1 a 3 cm</text>
</svg>`;
}

function generateAllSizeChartSvgs() {
  if (!fs.existsSync(CHARTS_DIR)) {
    fs.mkdirSync(CHARTS_DIR, { recursive: true });
  }
  const generated = [];
  for (const [key, chart] of Object.entries(SIZE_CHARTS)) {
    const filePath = path.join(CHARTS_DIR, chart.filename);
    fs.writeFileSync(filePath, buildSizeChartSvg(chart), 'utf8');
    generated.push({ key, url: `/img/medidas/${chart.filename}` });
  }
  return generated;
}

/**
 * Seleciona automaticamente a imagem de tabela de medidas correta para qualquer produto da loja.
 */
function getSizeChartUrlForProduct({ name = '', category = '', description = '', model = '' } = {}) {
  const cat = String(category || '').toLowerCase();
  const text = `${name} ${category} ${description} ${model}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    cat.includes('casaco') ||
    cat.includes('corta-vento') ||
    /\b(casaco|jaqueta|moletom|agasalho|corta[\s-]*vento|windbreaker|jacket|coat|hoodie|tracksuit|sweatshirt|bomber|parka)\b/.test(text)
  ) {
    return '/img/medidas/casaco.svg';
  }
  if (cat.includes('shorts') || cat.includes('bermuda') || /\b(shorts?|bermuda|calcao)\b/.test(text)) {
    if (!/\b(kit|conjunto)\b/.test(text)) {
      return '/img/medidas/shorts.svg';
    }
  }
  if (cat.includes('infantil') || /\b(infantil|kids?|crianca|juvenil)\b/.test(text)) {
    return '/img/medidas/infantil.svg';
  }
  if (cat.includes('feminin') || /\b(feminin|women|woman|ladies|baby\s*look)\b/.test(text)) {
    return '/img/medidas/feminino.svg';
  }
  if (cat.includes('nba') || cat.includes('regata') || /\b(nba|basquete|basketball|regata|swingman)\b/.test(text)) {
    return '/img/medidas/nba.svg';
  }
  if (/\bpolo\b/.test(text)) {
    return '/img/medidas/polo.svg';
  }
  if (cat.includes('kit') || /\b(kit\b|conjunto|treino)\b/.test(text)) {
    return '/img/medidas/kit_treino.svg';
  }
  if (cat.includes('retro') || /\b(retro|vintage|classic)\b/.test(text)) {
    return '/img/medidas/retro.svg';
  }
  if (/\b(jogador|player|authentic|slim\s*fit)\b/.test(text)) {
    return '/img/medidas/jogador.svg';
  }
  return '/img/medidas/torcedor.svg';
}

function appendSizeChartImage(images, productMeta) {
  const list = Array.isArray(images) ? images.filter(Boolean) : [];
  if (list.length === 0) return list;
  const chartUrl = getSizeChartUrlForProduct(productMeta);
  // Remove qualquer tabela de medidas antiga para evitar duplicatas e garantir que fique sempre no final
  const cleaned = list.filter((u) => !String(u).startsWith('/img/medidas/'));
  return [...cleaned, chartUrl];
}

module.exports = {
  SIZE_CHARTS,
  generateAllSizeChartSvgs,
  getSizeChartUrlForProduct,
  appendSizeChartImage
};
