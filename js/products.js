/* ==========================================================================
   C.W male — product rendering + purchase-inquiry modal
   ========================================================================== */

function CW_productCardHTML(p){
  const soldOut = p.stock <= 0;
  return `
  <div class="product-card" data-category="${p.category}">
    <div class="product-media">
      ${soldOut ? '<span class="product-tag sold">售罄</span>' : (p.sold>30 ? '<span class="product-tag">熱銷</span>' : '')}
      <img src="${p.image}" alt="${p.name}" loading="lazy">
    </div>
    <div class="product-body">
      <span class="product-cat">${p.category}</span>
      <h3 class="product-name">${p.name}</h3>
      <p class="text-sm" style="margin-bottom:14px;">${p.desc||''}</p>
      <div class="product-price">
        <span>NT$ ${Number(p.price).toLocaleString()}</span>
        <button class="btn btn-sm ${soldOut?'btn-ghost':'btn-accent'}" ${soldOut?'disabled':''} onclick="CW_openInquiry('${p.id}')">
          ${soldOut ? '暫無庫存' : '我要詢問'}
        </button>
      </div>
    </div>
  </div>`;
}

function CW_renderProducts(targetSelector, products, opts){
  opts = opts || {};
  const el = document.querySelector(targetSelector);
  if(!el) return;
  if(!products.length){
    el.innerHTML = '<div class="empty-state">目前沒有符合條件的商品</div>';
    return;
  }
  el.innerHTML = products.map(CW_productCardHTML).join('');
}

/* ---- Purchase inquiry modal ---- */
function CW_openInquiry(productId){
  const product = CW_DB.getProduct(productId);
  if(!product) return;
  document.getElementById('inquiryProductId').value = productId;
  document.getElementById('inquiryProductName').textContent = product.name;
  document.getElementById('inquiryProductPrice').textContent = 'NT$ ' + Number(product.price).toLocaleString();
  document.getElementById('inquiryProductImg').src = product.image;
  document.getElementById('inquiryQty').value = 1;
  CW_openModal('inquiryModal');
}

document.addEventListener('DOMContentLoaded', ()=>{
  const form = document.getElementById('inquiryForm');
  if(!form) return;
  form.addEventListener('submit', (e)=>{
    e.preventDefault();
    const productId = document.getElementById('inquiryProductId').value;
    const product = CW_DB.getProduct(productId);
    if(!product) return;
    CW_DB.addOrder({
      productId: product.id,
      productName: product.name,
      price: product.price,
      qty: Number(document.getElementById('inquiryQty').value) || 1,
      buyerName: document.getElementById('inquiryName').value.trim(),
      phone: document.getElementById('inquiryPhone').value.trim(),
      contact: document.getElementById('inquiryContact').value.trim(),
      note: document.getElementById('inquiryNote').value.trim()
    });
    CW_closeModal('inquiryModal');
    form.reset();
    CW_toast('已送出詢問單，我們將盡快與您聯繫');
  });
});
