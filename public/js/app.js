/**
 * FANATICS IMPORTS — VITRINE DINÂMICA, FAVORITOS, CARROSSEL, COMPARTILHAMENTO E POLÍTICAS
 * Desenvolvido por Maycon Silva
 */

const FAV_STORAGE_KEY = 'fanatics_imports_favorites_v1';

let allProducts = [];
let activeCategory = 'Todas';
let activeModelFilter = 'Todos';
let searchTerm = '';
let activeSort = 'recent';
let showOnlyFavorites = false;
let selectedModalProduct = null;
let selectedModalSize = null;
let modalPhotos = [];
let modalPhotoIndex = 0;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFavorites() {
  try {
    const arr = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY)) || [];
    return new Set(arr.map((n) => Number(n)));
  } catch {
    return new Set();
  }
}

function saveFavorites(set) {
  localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(Array.from(set)));
  updateFavCountBadge();
}

function updateFavCountBadge() {
  const count = getFavorites().size;
  const badge = document.getElementById('favCountBadge');
  if (badge) badge.textContent = count;
  const mobileFavBadge = document.getElementById('mobileNavFavBadge');
  if (mobileFavBadge) {
    mobileFavBadge.textContent = count;
    mobileFavBadge.style.display = count > 0 ? 'inline-flex' : 'none';
  }
}

function toggleFavorite(productId, event) {
  if (event) event.stopPropagation();
  const favs = getFavorites();
  const id = Number(productId);
  if (favs.has(id)) {
    favs.delete(id);
    showToast('Removido dos favoritos.');
  } else {
    favs.add(id);
    showToast('Salvo nos seus favoritos! ♥');
  }
  saveFavorites(favs);
  renderProducts();
}

function getEffectivePrice(product) {
  const hasPromo = product.promoPrice && Number(product.promoPrice) < Number(product.price);
  return hasPromo ? Number(product.promoPrice) : Number(product.price);
}

function matchesModelFilter(product, model) {
  if (!model || model === 'Todos') return true;
  const text = `${product.name || ''} ${product.description || ''} ${product.category || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (model === 'Jogador') return /\b(jogador|player|authentic|match)\b/.test(text);
  if (model === 'Torcedor') return /\b(torcedor|fan|stadium)\b/.test(text);
  if (model === 'Feminino') return /\b(feminin|women|woman|ladies|baby look)\b/.test(text);
  if (model === 'Retrô') return /\b(retro|classic|vintage)\b/.test(text);
  if (model === 'Edição Especial') return /\b(edicao especial|especial|special|comemorativa|limited)\b/.test(text);
  return true;
}

function clearAllFilters() {
  activeCategory = 'Todas';
  activeModelFilter = 'Todos';
  searchTerm = '';
  showOnlyFavorites = false;
  const searchInput = document.getElementById('searchInput');
  if (searchInput) searchInput.value = '';
  document.getElementById('favoritesFilterBtn')?.classList.remove('active');
  document.querySelectorAll('.category-pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.category === 'Todas');
  });
  document.querySelectorAll('.model-filter-pill').forEach((b) => {
    b.classList.toggle('active', b.dataset.model === 'Todos');
  });
  renderProducts();
}

function copyBannerCoupon() {
  const code = (document.getElementById('promoBannerCouponCode')?.textContent || '').trim();
  if (!code) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(() => {
      showToast(`Cupom ${code} copiado! Aplique no carrinho.`);
    }).catch(() => {
      showToast(`Use o cupom ${code} no carrinho!`);
    });
  } else {
    showToast(`Use o cupom ${code} no carrinho!`);
  }
}

let storeWhatsappNumber = '5521999999999';

async function syncStoreInfo() {
  try {
    const res = await fetch('/api/store-info');
    if (!res.ok) return;
    const info = await res.json();
    const waBtn = document.getElementById('floatingWhatsappBtn');
    if (info.whatsappNumber) {
      storeWhatsappNumber = info.whatsappNumber;
      if (waBtn) {
        const msg = encodeURIComponent(`Olá! Vim pelo site da ${info.storeName} e preciso de ajuda.`);
        waBtn.href = `https://wa.me/${info.whatsappNumber}?text=${msg}`;
      }
    }
    if (typeof storeShippingCfg !== 'undefined' && info.freeShippingThreshold !== undefined) {
      storeShippingCfg.freeShippingThreshold = Number(info.freeShippingThreshold);
      if (typeof updateCartUI === 'function') updateCartUI();
    }
    const topBar = document.getElementById('topAnnouncementBar');
    if (topBar && info.topAnnouncement) {
      topBar.textContent = info.topAnnouncement;
    }
    const promoStrip = document.getElementById('promoBannerStrip');
    const promoText = document.getElementById('promoBannerText');
    const promoCode = document.getElementById('promoBannerCouponCode');
    if (promoStrip) {
      const hasBanner = Boolean((info.featuredBannerText || '').trim() || (info.featuredCouponCode || '').trim());
      promoStrip.style.display = hasBanner ? 'block' : 'none';
      if (promoText && info.featuredBannerText) promoText.textContent = info.featuredBannerText;
      if (promoCode && info.featuredCouponCode) promoCode.textContent = info.featuredCouponCode.toUpperCase();
    }
  } catch {}
}

async function loadCategories() {
  const bar = document.getElementById('categoriesBar');
  if (!bar) return;

  try {
    const response = await fetch('/api/categories');
    if (!response.ok) return;
    const categories = await response.json();

    bar.innerHTML = `
      <button class="category-pill active" data-category="Todas">Todas as Categorias</button>
      ${categories
        .map((cat) => `<button class="category-pill" data-category="${esc(cat.name)}">${esc(cat.name)}</button>`)
        .join('')}
    `;

    bindCategoryButtons();
  } catch (err) {
    console.error('Erro ao carregar categorias:', err);
  }
}

function bindCategoryButtons() {
  const categoryButtons = document.querySelectorAll('.category-pill');
  categoryButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      categoryButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeCategory = btn.dataset.category;
      showOnlyFavorites = false;
      document.getElementById('favoritesFilterBtn')?.classList.remove('active');
      renderProducts();
    });
  });
}

function bindModelFilterButtons() {
  const modelButtons = document.querySelectorAll('.model-filter-pill');
  modelButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      modelButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeModelFilter = btn.dataset.model || 'Todos';
      renderProducts();
    });
  });
}

function renderHighlightsCarousel() {
  const section = document.getElementById('highlightsSection');
  const track = document.getElementById('highlightsTrack');
  if (!section || !track) return;

  const availableList = allProducts.filter((p) => p.available && p.stock > 0);
  if (availableList.length < 3) {
    section.style.display = 'none';
    return;
  }

  // Prioriza produtos em oferta e mais recentes
  const sorted = [...availableList].sort((a, b) => {
    const aPromo = a.promoPrice && Number(a.promoPrice) < Number(a.price) ? 1 : 0;
    const bPromo = b.promoPrice && Number(b.promoPrice) < Number(b.price) ? 1 : 0;
    if (bPromo !== aPromo) return bPromo - aPromo;
    return Number(b.id) - Number(a.id);
  });

  const picks = sorted.slice(0, 10);
  section.style.display = 'block';
  track.innerHTML = picks
    .map((p) => {
      const hasPromo = p.promoPrice && Number(p.promoPrice) < Number(p.price);
      const finalPrice = hasPromo ? Number(p.promoPrice) : Number(p.price);
      const pct = hasPromo ? Math.max(1, Math.round(((p.price - p.promoPrice) / p.price) * 100)) : 0;
      return `
        <button type="button" class="highlight-card" onclick="openProductModal(${Number(p.id)})">
          <img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" />
          <span class="highlight-badge">${hasPromo ? `-${pct}% OFF` : 'NOVO'}</span>
          <div class="highlight-body">
            <div class="highlight-title">${esc(p.name)}</div>
            <div class="highlight-price">${formatCurrency(finalPrice)}</div>
          </div>
        </button>
      `;
    })
    .join('');

  if (!track.dataset.controlsBound) {
    track.dataset.controlsBound = '1';
    const prevBtn = document.getElementById('highlightsPrevBtn');
    const nextBtn = document.getElementById('highlightsNextBtn');
    const step = () => Math.max(300, Math.round(track.clientWidth * 0.75));

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        track.scrollBy({ left: -step(), behavior: 'smooth' });
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        track.scrollBy({ left: step(), behavior: 'smooth' });
      });
    }
    // Permite rolar horizontalmente usando a rodinha do mouse no PC
    track.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          const canScrollLeft = track.scrollLeft > 0;
          const canScrollRight = track.scrollLeft + track.clientWidth < track.scrollWidth - 2;
          if ((e.deltaY < 0 && canScrollLeft) || (e.deltaY > 0 && canScrollRight)) {
            e.preventDefault();
            track.scrollLeft += e.deltaY;
          }
        }
      },
      { passive: false }
    );
  }
}

async function loadProducts() {
  const countEl = document.getElementById('productsCount');
  try {
    const response = await fetch('/api/products');
    if (!response.ok) throw new Error('Falha ao buscar produtos');
    allProducts = await response.json();
    renderHighlightsCarousel();
    renderProducts();

    // Abre automaticamente o produto se o link tiver ?produto=ID
    const params = new URLSearchParams(window.location.search);
    const sharedProdId = parseInt(params.get('produto'), 10);
    if (sharedProdId && allProducts.some((p) => p.id === sharedProdId)) {
      openProductModal(sharedProdId);
    }
  } catch (err) {
    console.error('Erro ao carregar catálogo:', err);
    if (countEl) countEl.textContent = 'Erro ao carregar produtos do servidor.';
  }
}

function renderProducts() {
  const grid = document.getElementById('productsGrid');
  const countEl = document.getElementById('productsCount');
  const headingEl = document.getElementById('catalogHeading');
  if (!grid) return;

  const favs = getFavorites();

  let filtered = allProducts.filter((p) => {
    if (showOnlyFavorites && !favs.has(Number(p.id))) return false;
    const matchesCategory = activeCategory === 'Todas' || p.category === activeCategory;
    if (!matchesCategory) return false;
    if (!matchesModelFilter(p, activeModelFilter)) return false;
    const term = searchTerm.toLowerCase();
    const matchesSearch =
      p.name.toLowerCase().includes(term) ||
      p.category.toLowerCase().includes(term) ||
      (p.description && p.description.toLowerCase().includes(term));
    return matchesSearch;
  });

  if (activeSort === 'price_asc') {
    filtered = [...filtered].sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b));
  } else if (activeSort === 'price_desc') {
    filtered = [...filtered].sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a));
  } else if (activeSort === 'promo') {
    filtered = [...filtered].sort((a, b) => {
      const aPromo = a.promoPrice && a.promoPrice < a.price ? 1 : 0;
      const bPromo = b.promoPrice && b.promoPrice < b.price ? 1 : 0;
      return bPromo - aPromo;
    });
  }

  if (headingEl) {
    if (showOnlyFavorites) {
      headingEl.innerHTML = `MEUS <span>FAVORITOS</span>`;
    } else {
      const modelSuffix = activeModelFilter !== 'Todos' ? ` • ${esc(activeModelFilter.toUpperCase())}` : '';
      headingEl.innerHTML =
        activeCategory === 'Todas'
          ? `CATÁLOGO <span>COMPLETO${modelSuffix}</span>`
          : `CATEGORIA: <span>${esc(activeCategory.toUpperCase())}${modelSuffix}</span>`;
    }
  }

  if (countEl) {
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'produto encontrado' : 'produtos encontrados'}`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 50px 20px; background: var(--bg-card); border-radius: 12px; border: 1px solid var(--border-color);">
        <h3 style="margin-bottom: 8px;">${showOnlyFavorites ? 'Você ainda não favoritou nenhuma peça' : 'Nenhum produto encontrado'}</h3>
        <p style="color: var(--text-secondary); margin-bottom: 16px;">${
          showOnlyFavorites
            ? 'Clique no coração ♥ em qualquer camisa para salvar na sua lista de desejos.'
            : 'Tente buscar por outro termo ou limpe os filtros ativos.'
        }</p>
        <button type="button" class="btn-outline" onclick="clearAllFilters()">Limpar filtros e ver tudo</button>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered
    .map((product) => {
      const hasPromo = product.promoPrice && Number(product.promoPrice) < Number(product.price);
      const finalPrice = hasPromo ? Number(product.promoPrice) : Number(product.price);
      const discountPct = hasPromo
        ? Math.max(1, Math.round(((Number(product.price) - Number(product.promoPrice)) / Number(product.price)) * 100))
        : 0;
      const isAvailable = product.available && product.stock > 0;
      const isFav = favs.has(Number(product.id));
      const secondaryImg =
        Array.isArray(product.images) &&
        product.images.length > 1 &&
        product.images[1] !== product.image &&
        !String(product.images[1]).startsWith('/img/medidas/')
          ? product.images[1]
          : null;

      return `
        <article class="product-card">
          <div class="product-image-wrap" onclick="openProductModal(${Number(product.id)})" style="cursor: pointer;">
            <img src="${esc(product.image)}" alt="${esc(product.name)}" loading="lazy" />
            ${
              secondaryImg
                ? `<img class="product-img-secondary" src="${esc(secondaryImg)}" alt="${esc(product.name)} — verso" loading="lazy" />`
                : ''
            }
            <div class="product-badges">
              ${hasPromo ? `<span class="badge-promo">-${discountPct}% OFF</span>` : ''}
              ${product.customizable ? `<span class="badge-custom">Personalizável</span>` : ''}
              ${!isAvailable ? `<span class="badge-soldout">Esgotado</span>` : ''}
            </div>
            <button type="button" class="fav-btn ${isFav ? 'active' : ''}" title="${isFav ? 'Remover dos favoritos' : 'Salvar nos favoritos'}" onclick="toggleFavorite(${Number(product.id)}, event)">
              ${isFav ? '♥' : '♡'}
            </button>
          </div>

          <div class="product-info">
            <span class="product-category">${esc(product.category)}</span>
            <h3 class="product-title">${esc(product.name)}</h3>

            <div class="product-sizes-preview">
              ${product.sizes.map((s) => `<span class="size-chip">${esc(s)}</span>`).join('')}
            </div>

            <div class="product-price-box">
              ${hasPromo ? `<span class="price-old">${formatCurrency(product.price)}</span>` : ''}
              <span class="price-current">${formatCurrency(finalPrice)}</span>
              <span class="price-pix-note">à vista no PIX</span>
              <span class="price-installment">ou até 3x de ${formatCurrency(finalPrice / 3)} sem juros</span>
            </div>

            <button
              type="button"
              class="btn-buy-card"
              ${!isAvailable ? 'disabled' : ''}
              onclick="openProductModal(${Number(product.id)})"
            >
              ${isAvailable ? 'Escolher Tamanho e Comprar' : 'Indisponível no Momento'}
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

function updateModalGalleryDisplay() {
  const mainImg = document.getElementById('modalMainImage');
  const counterEl = document.getElementById('modalGalleryCounter');
  if (mainImg && modalPhotos[modalPhotoIndex]) {
    mainImg.src = modalPhotos[modalPhotoIndex];
  }
  if (counterEl) {
    counterEl.textContent = `${modalPhotoIndex + 1} / ${modalPhotos.length}`;
  }
  document.querySelectorAll('.modal-thumb-btn').forEach((b, i) => {
    b.style.borderColor = i === modalPhotoIndex ? 'var(--green-primary)' : 'var(--border-color)';
  });
}

function setModalPhotoIndex(idx) {
  if (modalPhotos.length === 0) return;
  modalPhotoIndex = ((idx % modalPhotos.length) + modalPhotos.length) % modalPhotos.length;
  updateModalGalleryDisplay();
}

function stepModalPhoto(delta) {
  setModalPhotoIndex(modalPhotoIndex + delta);
}

function shareProductWhatsApp(productId) {
  const p = allProducts.find((item) => item.id === productId);
  if (!p) return;
  const shareUrl = `${window.location.origin}/?produto=${p.id}`;
  const price = formatCurrency(getEffectivePrice(p));
  const text = encodeURIComponent(`Olha essa peça na Fanatics Imports: ${p.name} por ${price} 🔥\n${shareUrl}`);
  window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
}

function copyProductLink(productId) {
  const shareUrl = `${window.location.origin}/?produto=${productId}`;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(shareUrl).then(() => showToast('Link do produto copiado!'));
  } else {
    showToast('Copie o link na barra do navegador.');
  }
}

function selectSizeGuideChart(chartUrl) {
  const url = chartUrl || '/img/medidas/torcedor.svg';
  const img = document.getElementById('sizeGuideImage');
  if (img) img.src = url;
  document.querySelectorAll('#sizeGuideTabs .model-filter-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.chart === url);
  });
}

function openSizeGuideModal(chartUrl) {
  const targetUrl = typeof chartUrl === 'string' && chartUrl.startsWith('/img/medidas/')
    ? chartUrl
    : '/img/medidas/torcedor.svg';
  selectSizeGuideChart(targetUrl);
  document.getElementById('sizeGuideModal')?.classList.add('open');
}

function openPolicyModal(type) {
  const modal = document.getElementById('policyModal');
  const titleEl = document.getElementById('policyModalTitle');
  const bodyEl = document.getElementById('policyModalBody');
  if (!modal || !titleEl || !bodyEl) return;

  const content = {
    trocas: {
      title: 'TROCAS E DEVOLUÇÕES',
      html: `
        <p>Você tem até <strong>7 dias corridos</strong> após o recebimento para solicitar troca ou devolução por arrependimento, conforme o Código de Defesa do Consumidor.</p>
        <p><strong>Peças personalizadas (com Nome e Número):</strong> por serem feitas sob encomenda, possuem troca garantida em caso de defeito de fabricação ou erro na personalização.</p>
        <p>Para solicitar, basta chamar no nosso WhatsApp informando o código do pedido (ex: <code>#FI-0001</code>).</p>
      `
    },
    envio: {
      title: 'PRAZOS E ENVIOS',
      html: `
        <p>Enviamos para <strong>todo o Brasil</strong> com código de rastreio atualizado diretamente na aba <em>Rastrear Pedido</em> do site.</p>
        <p><strong>Frete Grátis:</strong> disponível automaticamente para pedidos acima do valor promocional vigente.</p>
        <p><strong>Opções:</strong> PAC Econômico (5 a 9 dias úteis), SEDEX Expresso (2 a 4 dias úteis) ou Retirada / Combinar pelo WhatsApp.</p>
      `
    },
    privacidade: {
      title: 'PRIVACIDADE E LGPD',
      html: `
        <p>A <strong>Fanatics Imports</strong> respeita a Lei Geral de Proteção de Dados (LGPD — Lei nº 13.709/2018).</p>
        <p>Seus dados (nome, telefone, CPF e endereço) são utilizados exclusivamente para emissão do pedido, cálculo de entrega e acompanhamento do envio, nunca sendo compartilhados com terceiros não autorizados.</p>
      `
    }
  };

  const chosen = content[type] || content.trocas;
  titleEl.textContent = chosen.title;
  bodyEl.innerHTML = chosen.html;
  modal.classList.add('open');
}

function openProductModal(productId) {
  const product = allProducts.find((p) => p.id === productId);
  if (!product) return;

  selectedModalProduct = product;
  selectedModalSize = product.sizes[0] || null;

  const hasPromo = product.promoPrice && Number(product.promoPrice) < Number(product.price);
  const finalPrice = hasPromo ? product.promoPrice : product.price;
  modalPhotos = Array.isArray(product.images) && product.images.length > 0 ? product.images : [product.image];
  modalPhotoIndex = 0;

  const thumbsHtml =
    modalPhotos.length > 1
      ? `<div style="display: flex; gap: 8px; margin-top: 10px; overflow-x: auto; padding-bottom: 4px;">
          ${modalPhotos
            .map(
              (url, idx) => `
              <button type="button" class="modal-thumb-btn"
                style="width: 58px; height: 58px; border-radius: 6px; overflow: hidden; border: 2px solid ${
                  idx === 0 ? 'var(--green-primary)' : 'var(--border-color)'
                }; background: #101010; flex-shrink: 0;"
                onclick="setModalPhotoIndex(${idx})">
                <img src="${esc(url)}" alt="Foto ${idx + 1}" style="width: 100%; height: 100%; object-fit: cover;" />
              </button>
            `
            )
            .join('')}
        </div>`
      : '';

  const relatedList = allProducts
    .filter((item) => item.id !== product.id && item.available && item.stock > 0)
    .sort((a, b) => {
      const aSameCat = a.category === product.category ? 1 : 0;
      const bSameCat = b.category === product.category ? 1 : 0;
      return bSameCat - aSameCat;
    })
    .slice(0, 4);

  const relatedHtml =
    relatedList.length > 0
      ? `
        <div class="related-products-section">
          <h4>VOCÊ TAMBÉM PODE GOSTAR</h4>
          <div class="related-products-grid">
            ${relatedList
              .map(
                (rel) => `
                <button type="button" class="related-card" onclick="openProductModal(${Number(rel.id)})">
                  <img src="${esc(rel.image)}" alt="${esc(rel.name)}" loading="lazy" />
                  <div class="related-card-body">
                    <div class="related-card-title">${esc(rel.name)}</div>
                    <div class="related-card-price">${formatCurrency(getEffectivePrice(rel))}</div>
                  </div>
                </button>
              `
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  const modalBody = document.getElementById('modalProductBody');
  modalBody.innerHTML = `
    <div>
      <div class="modal-img-box">
        <img id="modalMainImage" src="${esc(modalPhotos[0])}" alt="${esc(product.name)}" onclick="openImageZoom()" title="Clique para ampliar" />
        <span class="zoom-hint-badge">🔍 Ampliar</span>
        ${
          modalPhotos.length > 1
            ? `
            <button type="button" class="gallery-arrow prev" aria-label="Foto anterior" onclick="stepModalPhoto(-1)">‹</button>
            <button type="button" class="gallery-arrow next" aria-label="Próxima foto" onclick="stepModalPhoto(1)">›</button>
            <span class="gallery-counter" id="modalGalleryCounter">1 / ${modalPhotos.length}</span>
          `
            : ''
        }
      </div>
      ${thumbsHtml}
    </div>

    <div>
      <span class="product-category">${esc(product.category)}</span>
      <h2 style="font-size: 1.7rem; margin: 4px 0 10px; line-height: 1.15;">${esc(product.name)}</h2>
      <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 16px;">${esc(product.description)}</p>

      <div style="margin-bottom: 16px;">
        ${hasPromo ? `<span class="price-old">${formatCurrency(product.price)}</span>` : ''}
        <span class="price-current" style="font-size: 1.75rem;">${formatCurrency(finalPrice)}</span>
        <span style="display: block; font-size: 0.78rem; color: var(--green-primary);">Estoque disponível: ${Number(product.stock)} unidades</span>
      </div>

      <div>
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <strong style="font-size: 0.85rem; color: var(--text-secondary);">1. SELECIONE O TAMANHO:</strong>
          <button type="button" class="size-guide-btn" onclick="openSizeGuideModal('${esc(product.sizeChartImage || '/img/medidas/torcedor.svg')}')">📏 Ver Guia de Medidas</button>
        </div>
        <div class="size-selector" id="modalSizeSelector">
          ${product.sizes
            .map((size, idx) => {
              const kidsAgeMap = {
                '16': '2–3a',
                '18': '3–4a',
                '20': '4–5a',
                '22': '6–7a',
                '24': '8–9a',
                '26': '10–11a',
                '28': '12–13a'
              };
              const ageHint = kidsAgeMap[String(size).trim()];
              const label = ageHint ? `${esc(size)} (${ageHint})` : esc(size);
              return `
              <button type="button" class="size-btn ${idx === 0 ? 'selected' : ''}" onclick="selectModalSize('${esc(size)}', this)">
                ${label}
              </button>
            `;
            })
            .join('')}
        </div>
      </div>

      ${
        product.customizable
          ? (() => {
              const nameNumExtra =
                typeof storeShippingCfg !== 'undefined' ? Number(storeShippingCfg.customNameNumberPrice || 0) : 0;
              const patchExtra =
                typeof storeShippingCfg !== 'undefined' ? Number(storeShippingCfg.customPatchPrice ?? 15) : 15;
              const nameNumTag = nameNumExtra > 0 ? ` (+${formatCurrency(nameNumExtra)})` : ' (Grátis)';
              const patchTag = patchExtra > 0 ? ` (+${formatCurrency(patchExtra)})` : ' (Grátis)';
              return `
          <div class="custom-box">
            <label class="custom-toggle">
              <input type="checkbox" id="enableCustomCheckbox" onchange="toggleCustomFields(this.checked)" />
              Personalizar com Nome e Número <strong style="color: var(--green-primary);">${nameNumTag}</strong>
            </label>
            <div class="custom-fields" id="customFieldsContainer">
              <div>
                <label style="font-size: 0.75rem; color: var(--text-secondary);">Nome na Camisa</label>
                <input type="text" id="customNameInput" class="form-control" maxlength="16" placeholder="Ex: SILVA" style="text-transform: uppercase;" />
              </div>
              <div>
                <label style="font-size: 0.75rem; color: var(--text-secondary);">Número</label>
                <input type="text" id="customNumberInput" class="form-control" maxlength="2" placeholder="Ex: 10" />
              </div>
            </div>
            <div style="margin-top: 10px;">
              <label for="customPatchSelect" style="font-size: 0.76rem; color: var(--text-secondary); display: block; margin-bottom: 4px;">
                Patch Oficial na Manga <strong style="color: var(--green-primary);">${patchTag}</strong>
              </label>
              <select id="customPatchSelect" class="form-control" style="padding: 8px 10px; font-size: 0.84rem;" onchange="updateModalDynamicPrice()">
                <option value="Nenhum">Sem Patch</option>
                <option value="Brasileirão">Patch Brasileirão</option>
                <option value="Libertadores">Patch Libertadores</option>
                <option value="Champions League">Patch Champions League</option>
                <option value="Premier League">Patch Premier League</option>
                <option value="Copa do Mundo">Patch Copa do Mundo</option>
                <option value="Mundial de Clubes">Patch Mundial de Clubes</option>
              </select>
            </div>
          </div>
        `;
            })()
          : ''
      }

      <button type="button" class="btn-primary" style="width: 100%;" id="modalAddToCartBtn" onclick="confirmAddToCart()">
        Adicionar ao Carrinho — ${formatCurrency(finalPrice)}
      </button>

      <button type="button" class="btn-whatsapp-buy" onclick="orderProductWhatsApp()">
        💬 Pedir direto no WhatsApp
      </button>

      <div class="modal-share-row">
        <button type="button" class="btn-share-wa" onclick="shareProductWhatsApp(${Number(product.id)})">
          📤 Compartilhar
        </button>
        <button type="button" class="btn-share-wa" onclick="copyProductLink(${Number(product.id)})">
          🔗 Copiar Link
        </button>
      </div>
    </div>

    <div class="modal-reviews-section" id="modalProductReviewsBox">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
        <h4 style="font-family: 'Rajdhani', sans-serif; font-size: 1.05rem; color: var(--green-primary); margin: 0;">
          ★ AVALIAÇÕES DESTA PEÇA
        </h4>
        <span id="modalReviewsSummary" style="font-size: 0.78rem; color: var(--text-secondary);">Carregando avaliações...</span>
      </div>
      <div class="modal-reviews-list" id="modalReviewsList"></div>
      <form class="modal-review-form" onsubmit="submitProductReview(event, ${Number(product.id)})">
        <strong style="font-size: 0.8rem; color: var(--text-primary);">Comprou esta peça? Deixe sua avaliação:</strong>
        <div style="display: grid; grid-template-columns: 1fr 1fr 110px; gap: 6px;">
          <input type="text" id="revNameInput" class="form-control" placeholder="Seu nome *" required style="padding: 7px 10px; font-size: 0.82rem;" />
          <input type="text" id="revCityInput" class="form-control" placeholder="Cidade/UF (opcional)" style="padding: 7px 10px; font-size: 0.82rem;" />
          <select id="revRatingSelect" class="form-control" style="padding: 7px 8px; font-size: 0.82rem;">
            <option value="5">★★★★★ 5</option>
            <option value="4">★★★★☆ 4</option>
            <option value="3">★★★☆☆ 3</option>
            <option value="2">★★☆☆☆ 2</option>
            <option value="1">★☆☆☆☆ 1</option>
          </select>
        </div>
        <textarea id="revCommentInput" class="form-control" rows="2" placeholder="Conte o que achou do tecido, tamanho e entrega..." required style="padding: 7px 10px; font-size: 0.82rem;"></textarea>
        <button type="submit" class="btn-outline" style="padding: 7px 14px; font-size: 0.8rem; align-self: flex-start;">Enviar Avaliação</button>
      </form>
    </div>

    ${relatedHtml}
  `;

  document.getElementById('productModal').classList.add('open');
  const modalBox = document.querySelector('#productModal .modal-content');
  if (modalBox) modalBox.scrollTop = 0;
  loadProductReviews(product.id);
}

function getModalComputedPrice() {
  if (!selectedModalProduct) return 0;
  let price = getEffectivePrice(selectedModalProduct);
  const customChecked = document.getElementById('enableCustomCheckbox')?.checked;
  const patchVal = document.getElementById('customPatchSelect')?.value || 'Nenhum';
  if (customChecked && typeof storeShippingCfg !== 'undefined') {
    price += Number(storeShippingCfg.customNameNumberPrice || 0);
  }
  if (patchVal && patchVal !== 'Nenhum' && typeof storeShippingCfg !== 'undefined') {
    price += Number(storeShippingCfg.customPatchPrice ?? 15);
  }
  return Number(price.toFixed(2));
}

function updateModalDynamicPrice() {
  const btn = document.getElementById('modalAddToCartBtn');
  if (btn && selectedModalProduct) {
    btn.textContent = `Adicionar ao Carrinho — ${formatCurrency(getModalComputedPrice())}`;
  }
}

async function loadProductReviews(productId) {
  const listEl = document.getElementById('modalReviewsList');
  const summaryEl = document.getElementById('modalReviewsSummary');
  if (!listEl || !summaryEl) return;
  try {
    const res = await fetch(`/api/products/${productId}/reviews`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.count === 0) {
      summaryEl.textContent = 'Seja o primeiro a avaliar';
      listEl.innerHTML = `<p style="font-size: 0.8rem; color: var(--text-muted);">Ainda não há avaliações aprovadas para este modelo.</p>`;
      return;
    }
    summaryEl.innerHTML = `<strong style="color:#facc15;">★ ${data.average}</strong> (${data.count} ${data.count === 1 ? 'avaliação' : 'avaliações'})`;
    listEl.innerHTML = data.reviews
      .map(
        (r) => `
        <div class="modal-review-item">
          <div class="modal-review-head">
            <strong>${esc(r.customerName)}${r.customerCity ? ` — ${esc(r.customerCity)}` : ''}</strong>
            <span style="color:#facc15; letter-spacing:1px;">${'★'.repeat(Number(r.rating || 5))}${'☆'.repeat(5 - Number(r.rating || 5))}</span>
          </div>
          <p style="color: var(--text-secondary); margin: 0;">${esc(r.comment)}</p>
        </div>
      `
      )
      .join('');
  } catch {}
}

async function submitProductReview(e, productId) {
  e.preventDefault();
  const customerName = (document.getElementById('revNameInput')?.value || '').trim();
  const customerCity = (document.getElementById('revCityInput')?.value || '').trim();
  const rating = parseInt(document.getElementById('revRatingSelect')?.value || '5', 10);
  const comment = (document.getElementById('revCommentInput')?.value || '').trim();

  try {
    const res = await fetch(`/api/products/${productId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerName, customerCity, rating, comment })
    });
    const data = await res.json();
    if (res.ok) {
      showToast(data.message || 'Avaliação enviada para aprovação!');
      e.target.reset();
    } else {
      showToast(data.error || 'Erro ao enviar avaliação.', true);
    }
  } catch {
    showToast('Erro de conexão ao enviar avaliação.', true);
  }
}

function openImageZoom() {
  const src = modalPhotos[modalPhotoIndex] || document.getElementById('modalMainImage')?.src;
  const lightbox = document.getElementById('imageZoomModal');
  const zoomImg = document.getElementById('zoomLightboxImg');
  if (!src || !lightbox || !zoomImg) return;
  zoomImg.src = src;
  lightbox.classList.add('open');
  lightbox.setAttribute('aria-hidden', 'false');
}

function closeImageZoom() {
  const lightbox = document.getElementById('imageZoomModal');
  if (!lightbox) return;
  lightbox.classList.remove('open');
  lightbox.setAttribute('aria-hidden', 'true');
}

function orderProductWhatsApp() {
  if (!selectedModalProduct) return;
  const size = selectedModalSize || (selectedModalProduct.sizes && selectedModalProduct.sizes[0]) || 'M';
  const customEnabled = document.getElementById('enableCustomCheckbox')?.checked;
  const customName = customEnabled ? (document.getElementById('customNameInput')?.value || '').trim().toUpperCase() : '';
  const customNumber = customEnabled ? (document.getElementById('customNumberInput')?.value || '').trim() : '';
  const customPatch = document.getElementById('customPatchSelect')?.value || 'Nenhum';
  const price = formatCurrency(getModalComputedPrice());
  const customParts = [];
  if (customName || customNumber) customParts.push(`${customName || '-'} #${customNumber || '-'}`);
  if (customPatch && customPatch !== 'Nenhum') customParts.push(`Patch ${customPatch}`);
  const customLine = customParts.length > 0 ? `\nPersonalização: ${customParts.join(' • ')}` : '';
  const msg = encodeURIComponent(
    `Olá! Quero pedir essa peça na Fanatics Imports:\n• Produto: ${selectedModalProduct.name}\n• Tamanho: ${size}${customLine}\n• Valor: ${price}\n• Link: ${window.location.origin}/?produto=${selectedModalProduct.id}`
  );
  window.open(`https://wa.me/${storeWhatsappNumber}?text=${msg}`, '_blank', 'noopener,noreferrer');
}

function selectModalSize(size, btnEl) {
  selectedModalSize = size;
  document.querySelectorAll('#modalSizeSelector .size-btn').forEach((b) => b.classList.remove('selected'));
  btnEl.classList.add('selected');
}

function toggleCustomFields(checked) {
  const container = document.getElementById('customFieldsContainer');
  if (container) {
    container.classList.toggle('visible', checked);
  }
  updateModalDynamicPrice();
}

function confirmAddToCart() {
  if (!selectedModalProduct) return;
  if (!selectedModalSize) {
    showToast('Selecione um tamanho antes de continuar.', true);
    return;
  }

  let customName = '';
  let customNumber = '';
  const customCheckbox = document.getElementById('enableCustomCheckbox');
  const customPatch = document.getElementById('customPatchSelect')?.value || 'Nenhum';

  if (customCheckbox && customCheckbox.checked) {
    customName = (document.getElementById('customNameInput')?.value || '').trim().toUpperCase();
    customNumber = (document.getElementById('customNumberInput')?.value || '').trim();

    if (!customName && !customNumber) {
      showToast('Informe o nome ou o número para a personalização.', true);
      return;
    }
  }

  const finalPrice = getModalComputedPrice();

  addToCart({
    id: selectedModalProduct.id,
    name: selectedModalProduct.name,
    category: selectedModalProduct.category,
    price: finalPrice,
    image: selectedModalProduct.image,
    size: selectedModalSize,
    customName,
    customNumber,
    customPatch
  });

  document.getElementById('productModal').classList.remove('open');
}

document.addEventListener('DOMContentLoaded', () => {
  updateFavCountBadge();
  bindCategoryButtons();
  bindModelFilterButtons();
  loadCategories();
  loadProducts();
  syncStoreInfo();

  const copyCouponBtn = document.getElementById('copyBannerCouponBtn');
  if (copyCouponBtn) {
    copyCouponBtn.addEventListener('click', copyBannerCoupon);
  }

  const searchInput = document.getElementById('searchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  if (searchInput) {
    const syncClearBtn = () => {
      if (clearSearchBtn) {
        clearSearchBtn.classList.toggle('visible', searchInput.value.trim().length > 0);
      }
    };
    searchInput.addEventListener('input', (e) => {
      searchTerm = e.target.value;
      syncClearBtn();
      renderProducts();
    });
    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchTerm = '';
        syncClearBtn();
        renderProducts();
        searchInput.focus();
      });
    }
  }

  const sortSelect = document.getElementById('sortSelect');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      activeSort = e.target.value;
      renderProducts();
    });
  }

  const favFilterBtn = document.getElementById('favoritesFilterBtn');
  const mobileNavHome = document.getElementById('mobileNavHome');
  const mobileNavSearch = document.getElementById('mobileNavSearch');
  const mobileNavFav = document.getElementById('mobileNavFav');
  const mobileNavCart = document.getElementById('mobileNavCart');

  function setMobileNavActive(activeBtn) {
    [mobileNavHome, mobileNavSearch, mobileNavFav, mobileNavCart].forEach((b) => {
      if (b) b.classList.toggle('active', b === activeBtn);
    });
  }

  if (favFilterBtn) {
    favFilterBtn.addEventListener('click', () => {
      showOnlyFavorites = !showOnlyFavorites;
      favFilterBtn.classList.toggle('active', showOnlyFavorites);
      if (mobileNavFav) mobileNavFav.classList.toggle('active', showOnlyFavorites);
      renderProducts();
    });
  }

  if (mobileNavHome) {
    mobileNavHome.addEventListener('click', () => {
      showOnlyFavorites = false;
      favFilterBtn?.classList.remove('active');
      setMobileNavActive(mobileNavHome);
      renderProducts();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  if (mobileNavSearch) {
    mobileNavSearch.addEventListener('click', () => {
      setMobileNavActive(mobileNavSearch);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => {
        searchInput?.focus();
      }, 280);
    });
  }

  if (mobileNavFav) {
    mobileNavFav.addEventListener('click', () => {
      showOnlyFavorites = !showOnlyFavorites;
      favFilterBtn?.classList.toggle('active', showOnlyFavorites);
      setMobileNavActive(showOnlyFavorites ? mobileNavFav : mobileNavHome);
      renderProducts();
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  if (mobileNavCart) {
    mobileNavCart.addEventListener('click', () => {
      if (typeof openCartDrawer === 'function') openCartDrawer();
    });
  }

  // Botão Voltar ao Topo
  const backToTopBtn = document.getElementById('backToTopBtn');
  if (backToTopBtn) {
    window.addEventListener(
      'scroll',
      () => {
        backToTopBtn.classList.toggle('visible', window.scrollY > 420);
      },
      { passive: true }
    );
    backToTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  const closeModalBtn = document.getElementById('closeProductModal');
  const modalOverlay = document.getElementById('productModal');
  if (closeModalBtn) {
    closeModalBtn.addEventListener('click', () => modalOverlay.classList.remove('open'));
  }
  if (modalOverlay) {
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) modalOverlay.classList.remove('open');
    });

    // Swipe horizontal na foto do produto no celular
    let touchStartX = 0;
    let touchStartY = 0;
    modalOverlay.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      },
      { passive: true }
    );
    modalOverlay.addEventListener(
      'touchend',
      (e) => {
        if (!e.changedTouches || e.changedTouches.length !== 1) return;
        const target = e.target;
        if (!target || !target.closest || !target.closest('.modal-img-box')) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
          stepModalPhoto(dx < 0 ? 1 : -1);
        }
      },
      { passive: true }
    );
  }

  const openSizeBtn = document.getElementById('openSizeGuideBtn');
  const closeSizeBtn = document.getElementById('closeSizeGuideModal');
  const sizeModal = document.getElementById('sizeGuideModal');
  if (openSizeBtn) openSizeBtn.addEventListener('click', () => openSizeGuideModal());
  if (closeSizeBtn) closeSizeBtn.addEventListener('click', () => sizeModal.classList.remove('open'));
  if (sizeModal) {
    sizeModal.addEventListener('click', (e) => {
      if (e.target === sizeModal) sizeModal.classList.remove('open');
    });
  }
  document.querySelectorAll('#sizeGuideTabs .model-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => selectSizeGuideChart(btn.dataset.chart));
  });

  const closePolicyBtn = document.getElementById('closePolicyModal');
  const policyModal = document.getElementById('policyModal');
  if (closePolicyBtn) closePolicyBtn.addEventListener('click', () => policyModal.classList.remove('open'));
  if (policyModal) {
    policyModal.addEventListener('click', (e) => {
      if (e.target === policyModal) policyModal.classList.remove('open');
    });
  }

  const imageZoomModal = document.getElementById('imageZoomModal');
  const closeImageZoomBtn = document.getElementById('closeImageZoomBtn');
  if (closeImageZoomBtn) closeImageZoomBtn.addEventListener('click', closeImageZoom);
  if (imageZoomModal) {
    imageZoomModal.addEventListener('click', closeImageZoom);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (imageZoomModal?.classList.contains('open')) {
        closeImageZoom();
        return;
      }
      modalOverlay?.classList.remove('open');
      sizeModal?.classList.remove('open');
      policyModal?.classList.remove('open');
    } else if (modalOverlay?.classList.contains('open')) {
      if (e.key === 'ArrowRight') stepModalPhoto(1);
      if (e.key === 'ArrowLeft') stepModalPhoto(-1);
    }
  });
});