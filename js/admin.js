/* ==========================================================================
   C.W male — admin dashboard logic
   ========================================================================== */

(function(){
  // ---- auth guard ----
  if(!CW_DB.isLoggedIn()){
    window.location.href = 'login.html';
    return;
  }

  // ---- modal + toast helpers (dashboard doesn't load main.js) ----
  window.CW_openModal = function(id){
    const el = document.getElementById(id);
    if(el) el.classList.add('open');
  };
  window.CW_closeModal = function(id){
    const el = document.getElementById(id);
    if(el) el.classList.remove('open');
  };
  document.querySelectorAll('.modal-overlay').forEach(overlay=>{
    overlay.addEventListener('click', (e)=>{ if(e.target === overlay) overlay.classList.remove('open'); });
  });
  window.CW_toast = function(message){
    let toast = document.querySelector('.toast');
    if(!toast){
      toast = document.createElement('div');
      toast.className = 'toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(()=> toast.classList.remove('show'), 3000);
  };

  // ---- view switching ----
  const navButtons = document.querySelectorAll('.admin-nav button');
  function switchView(viewName){
    navButtons.forEach(b=> b.classList.toggle('active', b.dataset.view===viewName));
    document.querySelectorAll('.admin-view').forEach(v=> v.classList.toggle('active', v.id==='view-'+viewName));
    if(viewName==='overview') renderOverview();
    if(viewName==='products') renderProducts();
    if(viewName==='orders') renderOrders();
    if(viewName==='wishes') renderWishes();
  }
  navButtons.forEach(btn=> btn.addEventListener('click', ()=> switchView(btn.dataset.view)));
  document.querySelectorAll('[data-switch]').forEach(btn=>{
    btn.addEventListener('click', ()=> switchView(btn.dataset.switch));
  });

  document.getElementById('logoutBtn').addEventListener('click', ()=>{
    CW_DB.logout();
    window.location.href = 'login.html';
  });

  const STATUS_LABEL = {
    pending:'<span class="badge badge-pending">待處理</span>',
    confirmed:'<span class="badge">已確認</span>',
    shipped:'<span class="badge badge-done">已出貨</span>',
    quoted:'<span class="badge">已估價</span>',
    completed:'<span class="badge badge-done">已完成</span>',
    cancelled:'<span class="badge badge-cancel">已取消</span>'
  };

  function timeFmt(iso){
    const d = new Date(iso);
    return d.toLocaleString('zh-TW', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
  }

  /* ================================================================ OVERVIEW */
  function renderOverview(){
    const stats = CW_DB.getStats();
    document.getElementById('kpiOrders').textContent = stats.orderCount;
    document.getElementById('kpiRevenue').innerHTML = 'NT$ <small>' + stats.revenue.toLocaleString() + '</small>';
    document.getElementById('kpiWishes').textContent = stats.wishCount;
    document.getElementById('kpiWishesPending').textContent = stats.pendingWishes + ' 筆待回覆';
    document.getElementById('kpiProducts').textContent = stats.productCount;
    document.getElementById('kpiLowStock').textContent = stats.lowStock + ' 件低庫存';

    const chart = document.getElementById('salesChart');
    if(!stats.topProducts.length){
      chart.innerHTML = '<div class="empty-state" style="width:100%;">尚無銷售數據</div>';
    }else{
      const max = Math.max(...stats.topProducts.map(p=>p[1]));
      chart.innerHTML = stats.topProducts.map(([name, qty])=>{
        const h = Math.max(6, Math.round((qty/max)*150));
        return `<div class="bar-col">
          <span class="bar-val">${qty}</span>
          <div class="bar" style="height:${h}px;"></div>
          <span class="bar-label">${name.length>8?name.slice(0,8)+'…':name}</span>
        </div>`;
      }).join('');
    }

    const orders = CW_DB.getOrders().slice(0,6);
    const tbody = document.querySelector('#recentOrdersTable tbody');
    tbody.innerHTML = orders.length ? orders.map(o=>`
      <tr>
        <td class="cell-strong">${o.productName}</td>
        <td>${o.buyerName}</td>
        <td>${o.phone}</td>
        <td>${o.qty}</td>
        <td>NT$ ${(o.price*o.qty).toLocaleString()}</td>
        <td>${STATUS_LABEL[o.status]||o.status}</td>
        <td>${timeFmt(o.createdAt)}</td>
      </tr>`).join('') : `<tr class="empty-row"><td colspan="7">尚無訂單資料</td></tr>`;
  }

  /* ================================================================ PRODUCTS */
  function renderProducts(filter){
    const tbody = document.getElementById('productsTableBody');
    let list = CW_DB.getProducts();
    if(filter){ list = list.filter(p=> p.name.toLowerCase().includes(filter.toLowerCase())); }
    if(!list.length){
      tbody.innerHTML = `<tr class="empty-row"><td colspan="8">沒有符合的商品</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(p=>`
      <tr>
        <td><img class="thumb" src="${p.image}" alt=""></td>
        <td class="cell-strong">${p.name}</td>
        <td>${p.category}</td>
        <td>NT$ ${Number(p.price).toLocaleString()}</td>
        <td>${p.stock}</td>
        <td>${p.sold||0}</td>
        <td><span class="badge ${p.status==='active'?'badge-done':''}">${p.status==='active'?'上架':'下架'}</span></td>
        <td>
          <div class="row-actions">
            <button class="icon-btn" title="編輯" onclick="CW_editProduct('${p.id}')">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
            </button>
            <button class="icon-btn danger" title="刪除" onclick="CW_deleteProduct('${p.id}')">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
            </button>
          </div>
        </td>
      </tr>`).join('');
  }

  document.getElementById('productSearch').addEventListener('input', (e)=> renderProducts(e.target.value));

  document.getElementById('addProductBtn').addEventListener('click', ()=>{
    document.getElementById('productForm').reset();
    document.getElementById('pf_id').value = '';
    document.getElementById('productModalLabel').textContent = '新增商品';
    document.getElementById('pf_imgPreview').src = 'https://picsum.photos/seed/cwmale-placeholder/600/800';
    CW_openModal('productModal');
  });

  window.CW_editProduct = function(id){
    const p = CW_DB.getProduct(id);
    if(!p) return;
    document.getElementById('productModalLabel').textContent = '編輯商品';
    document.getElementById('pf_id').value = p.id;
    document.getElementById('pf_name').value = p.name;
    document.getElementById('pf_category').value = p.category;
    document.getElementById('pf_status').value = p.status;
    document.getElementById('pf_price').value = p.price;
    document.getElementById('pf_stock').value = p.stock;
    document.getElementById('pf_desc').value = p.desc||'';
    document.getElementById('pf_image').value = p.image;
    document.getElementById('pf_imgPreview').src = p.image;
    CW_openModal('productModal');
  };

  window.CW_deleteProduct = function(id){
    const p = CW_DB.getProduct(id);
    if(!p) return;
    if(confirm(`確定要刪除「${p.name}」嗎？此操作無法復原。`)){
      CW_DB.deleteProduct(id);
      renderProducts(document.getElementById('productSearch').value);
      CW_toast('商品已刪除');
    }
  };

  document.getElementById('productForm').addEventListener('submit', (e)=>{
    e.preventDefault();
    const id = document.getElementById('pf_id').value;
    const imageVal = document.getElementById('pf_image').value.trim();
    CW_DB.saveProduct({
      id: id || undefined,
      name: document.getElementById('pf_name').value.trim(),
      category: document.getElementById('pf_category').value.trim(),
      status: document.getElementById('pf_status').value,
      price: Number(document.getElementById('pf_price').value),
      stock: Number(document.getElementById('pf_stock').value),
      desc: document.getElementById('pf_desc').value.trim(),
      image: imageVal || 'https://picsum.photos/seed/cwmale-' + Date.now() + '/900/1200'
    });
    CW_closeModal('productModal');
    renderProducts(document.getElementById('productSearch').value);
    CW_toast(id ? '商品已更新' : '商品已新增');
  });

  /* ================================================================ ORDERS */
  function renderOrders(){
    const tbody = document.getElementById('ordersTableBody');
    const orders = CW_DB.getOrders();
    if(!orders.length){
      tbody.innerHTML = `<tr class="empty-row"><td colspan="10">尚無訂單資料</td></tr>`;
      return;
    }
    tbody.innerHTML = orders.map(o=>`
      <tr>
        <td class="cell-strong">${o.productName}</td>
        <td>${o.buyerName}</td>
        <td>${o.phone}</td>
        <td>${o.contact||'-'}</td>
        <td>${o.qty}</td>
        <td>NT$ ${(o.price*o.qty).toLocaleString()}</td>
        <td style="max-width:160px;white-space:normal;">${o.note||'-'}</td>
        <td>${timeFmt(o.createdAt)}</td>
        <td>
          <select class="status-select" onchange="CW_setOrderStatus('${o.id}', this.value)">
            ${['pending','confirmed','shipped','cancelled'].map(s=>`<option value="${s}" ${o.status===s?'selected':''}>${{pending:'待處理',confirmed:'已確認',shipped:'已出貨',cancelled:'已取消'}[s]}</option>`).join('')}
          </select>
        </td>
        <td>
          <button class="icon-btn danger" title="刪除" onclick="CW_deleteOrder('${o.id}')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
          </button>
        </td>
      </tr>`).join('');
  }

  window.CW_setOrderStatus = function(id, status){
    CW_DB.updateOrderStatus(id, status);
    CW_toast('訂單狀態已更新');
  };
  window.CW_deleteOrder = function(id){
    if(confirm('確定要刪除此筆訂單資料嗎？')){
      CW_DB.deleteOrder(id);
      renderOrders();
      CW_toast('訂單已刪除');
    }
  };

  /* ================================================================ WISHES */
  function budgetLabel(w){
    if(w.budgetMin && w.budgetMax) return `NT$ ${w.budgetMin.toLocaleString()} - ${w.budgetMax.toLocaleString()}`;
    if(w.budgetMax) return `NT$ ${w.budgetMax.toLocaleString()} 以下`;
    if(w.budgetMin) return `NT$ ${w.budgetMin.toLocaleString()} 以上`;
    return '未提供';
  }

  function renderWishes(){
    const tbody = document.getElementById('wishesTableBody');
    const wishes = CW_DB.getWishes();
    if(!wishes.length){
      tbody.innerHTML = `<tr class="empty-row"><td colspan="10">尚無代購許願資料</td></tr>`;
      return;
    }
    tbody.innerHTML = wishes.map(w=>`
      <tr>
        <td class="cell-strong" style="cursor:pointer;" onclick="CW_viewWish('${w.id}')">${w.itemName}</td>
        <td>${w.size||'-'}</td>
        <td>${budgetLabel(w)}</td>
        <td>${w.contactName}</td>
        <td>${w.contactPhone}</td>
        <td>${w.contactLine||'-'}</td>
        <td style="max-width:160px;white-space:normal;">${w.note||'-'}</td>
        <td>${timeFmt(w.createdAt)}</td>
        <td>
          <select class="status-select" onchange="CW_setWishStatus('${w.id}', this.value)">
            ${['pending','quoted','completed','cancelled'].map(s=>`<option value="${s}" ${w.status===s?'selected':''}>${{pending:'待回覆',quoted:'已估價',completed:'已完成',cancelled:'已取消'}[s]}</option>`).join('')}
          </select>
        </td>
        <td>
          <div class="row-actions">
            <button class="icon-btn" title="查看詳情" onclick="CW_viewWish('${w.id}')">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            <button class="icon-btn danger" title="刪除" onclick="CW_deleteWish('${w.id}')">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
            </button>
          </div>
        </td>
      </tr>`).join('');
  }

  window.CW_setWishStatus = function(id, status){
    CW_DB.updateWishStatus(id, status);
    CW_toast('許願單狀態已更新');
  };
  window.CW_deleteWish = function(id){
    if(confirm('確定要刪除此筆代購許願資料嗎？')){
      CW_DB.deleteWish(id);
      renderWishes();
      CW_toast('許願單已刪除');
    }
  };
  window.CW_viewWish = function(id){
    const w = CW_DB.getWishes().find(x=>x.id===id);
    if(!w) return;
    document.getElementById('wishDetailBody').innerHTML = `
      <div class="form-group"><label>商品 / 品牌</label><p style="color:var(--ivory);">${w.itemName}</p></div>
      ${w.referenceLink ? `<div class="form-group"><label>參考連結</label><p>${w.referenceLink}</p></div>` : ''}
      <div class="form-row">
        <div class="form-group"><label>尺寸/顏色</label><p>${w.size||'-'}</p></div>
        <div class="form-group"><label>預算</label><p>${budgetLabel(w)}</p></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>姓名</label><p>${w.contactName}</p></div>
        <div class="form-group"><label>電話</label><p>${w.contactPhone}</p></div>
      </div>
      <div class="form-group"><label>LINE ID</label><p>${w.contactLine||'-'}</p></div>
      <div class="form-group"><label>備註</label><p>${w.note||'-'}</p></div>
      <div class="form-group"><label>送出時間</label><p>${timeFmt(w.createdAt)}</p></div>
    `;
    CW_openModal('wishDetailModal');
  };

  // initial render
  renderOverview();
})();
