/* ==========================================================================
   C.W male — client-side data layer
   Demo persistence via localStorage. Swap these functions for real API
   calls when a backend/database is connected; the rest of the site only
   talks to the functions below, never to localStorage directly.
   ========================================================================== */

const CW_DB = (function(){
  const KEYS = {
    PRODUCTS: 'cwmale_products_v1',
    ORDERS: 'cwmale_orders_v1',
    WISHES: 'cwmale_wishes_v1',
    AUTH: 'cwmale_admin_session',
    SEEDED: 'cwmale_seeded_v1'
  };

  const ADMIN_PASSWORD = 'cwmale2026'; // demo only — change before real use

  function img(seed){ return `https://picsum.photos/seed/${seed}/900/1200`; }

  const SEED_PRODUCTS = [
    { id:'p1', name:'純羊毛修身西裝外套', category:'外套', price:12800, stock:6, status:'active', image:img('cwmale-coat1'), desc:'義大利進口羊毛，剪裁俐落，適合正式場合與日常疊穿。', sold:18, createdAt:'2025-09-02' },
    { id:'p2', name:'質感素色長袖襯衫', category:'襯衫', price:2680, stock:24, status:'active', image:img('cwmale-shirt1'), desc:'高支數棉質面料，透氣不易皺，百搭單品。', sold:52, createdAt:'2025-09-10' },
    { id:'p3', name:'精紡毛料西裝褲', category:'褲類', price:3480, stock:14, status:'active', image:img('cwmale-pants1'), desc:'合身直筒版型，彈性腰圍設計，久站久坐皆舒適。', sold:31, createdAt:'2025-09-15' },
    { id:'p4', name:'牛皮拼接皮鞋', category:'鞋款', price:5200, stock:9, status:'active', image:img('cwmale-shoe1'), desc:'手工車線牛皮鞋面，簡約德比鞋型。', sold:22, createdAt:'2025-09-20' },
    { id:'p5', name:'極簡針織毛衣', category:'上衣', price:2280, stock:0, status:'active', image:img('cwmale-knit1'), desc:'細針織紋理，低調質感，秋冬必備基本款。', sold:40, createdAt:'2025-10-01' },
    { id:'p6', name:'硬挺純棉大衣', category:'外套', price:9800, stock:4, status:'active', image:img('cwmale-coat2'), desc:'挺版廓形設計，展現俐落輪廓線條。', sold:12, createdAt:'2025-10-10' },
    { id:'p7', name:'窄版牛仔長褲', category:'褲類', price:2980, stock:17, status:'active', image:img('cwmale-jeans1'), desc:'丹寧原色水洗，微彈布料修飾腿型。', sold:28, createdAt:'2025-10-18' },
    { id:'p8', name:'真皮極簡腰帶', category:'配件', price:1680, stock:30, status:'active', image:img('cwmale-belt1'), desc:'義式植鞣皮革，低調金屬釦頭。', sold:35, createdAt:'2025-10-25' },
    { id:'p9', name:'手工製皂香氛蠟燭',category:'配件', price:980,  stock:20, status:'inactive', image:img('cwmale-candle1'), desc:'限量香氛系列，型象展間限定款。', sold:5, createdAt:'2025-11-02' }
  ];

  function read(key, fallback){
    try{
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    }catch(e){ return fallback; }
  }
  function write(key, value){
    try{ localStorage.setItem(key, JSON.stringify(value)); }catch(e){ /* storage unavailable */ }
  }

  function seedIfNeeded(){
    if(!localStorage.getItem(KEYS.SEEDED)){
      write(KEYS.PRODUCTS, SEED_PRODUCTS);
      write(KEYS.ORDERS, []);
      write(KEYS.WISHES, []);
      localStorage.setItem(KEYS.SEEDED, '1');
    }
  }
  seedIfNeeded();

  function uid(prefix){ return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2,7); }

  /* ---------------- Products ---------------- */
  function getProducts(){ return read(KEYS.PRODUCTS, []); }
  function getActiveProducts(){ return getProducts().filter(p=>p.status==='active'); }
  function getProduct(id){ return getProducts().find(p=>p.id===id); }
  function saveProduct(product){
    const list = getProducts();
    if(product.id){
      const idx = list.findIndex(p=>p.id===product.id);
      if(idx>-1){ list[idx] = {...list[idx], ...product}; }
    } else {
      product.id = uid('p');
      product.createdAt = new Date().toISOString().slice(0,10);
      product.sold = product.sold || 0;
      list.push(product);
    }
    write(KEYS.PRODUCTS, list);
    return product;
  }
  function deleteProduct(id){
    write(KEYS.PRODUCTS, getProducts().filter(p=>p.id!==id));
  }

  /* ---------------- Orders (sales / purchase inquiries) ---------------- */
  function getOrders(){ return read(KEYS.ORDERS, []).sort((a,b)=> b.createdAt.localeCompare(a.createdAt)); }
  function addOrder(order){
    const list = read(KEYS.ORDERS, []);
    order.id = uid('o');
    order.status = 'pending';
    order.createdAt = new Date().toISOString();
    list.push(order);
    write(KEYS.ORDERS, list);
    // bump product sold counter as a lightweight sales signal
    const product = getProduct(order.productId);
    if(product){
      saveProduct({ id: product.id, sold: (product.sold||0) + Number(order.qty||1) });
    }
    return order;
  }
  function updateOrderStatus(id, status){
    const list = read(KEYS.ORDERS, []);
    const idx = list.findIndex(o=>o.id===id);
    if(idx>-1){ list[idx].status = status; write(KEYS.ORDERS, list); }
  }
  function deleteOrder(id){
    write(KEYS.ORDERS, read(KEYS.ORDERS, []).filter(o=>o.id!==id));
  }

  /* ---------------- Wishes (代購許願) ---------------- */
  function getWishes(){ return read(KEYS.WISHES, []).sort((a,b)=> b.createdAt.localeCompare(a.createdAt)); }
  function addWish(wish){
    const list = read(KEYS.WISHES, []);
    wish.id = uid('w');
    wish.status = 'pending';
    wish.createdAt = new Date().toISOString();
    list.push(wish);
    write(KEYS.WISHES, list);
    return wish;
  }
  function updateWishStatus(id, status){
    const list = read(KEYS.WISHES, []);
    const idx = list.findIndex(w=>w.id===id);
    if(idx>-1){ list[idx].status = status; write(KEYS.WISHES, list); }
  }
  function deleteWish(id){
    write(KEYS.WISHES, read(KEYS.WISHES, []).filter(w=>w.id!==id));
  }

  /* ---------------- Stats ---------------- */
  function getStats(){
    const orders = getOrders();
    const wishes = getWishes();
    const products = getProducts();
    const revenue = orders.reduce((sum,o)=> sum + (Number(o.price||0) * Number(o.qty||1)), 0);
    const pendingWishes = wishes.filter(w=>w.status==='pending').length;
    const lowStock = products.filter(p=>p.status==='active' && p.stock<=5).length;
    const salesByProduct = {};
    orders.forEach(o=>{
      salesByProduct[o.productName] = (salesByProduct[o.productName]||0) + Number(o.qty||1);
    });
    const topProducts = Object.entries(salesByProduct).sort((a,b)=>b[1]-a[1]).slice(0,6);
    return {
      orderCount: orders.length,
      revenue,
      wishCount: wishes.length,
      pendingWishes,
      productCount: products.length,
      lowStock,
      topProducts
    };
  }

  /* ---------------- Auth ---------------- */
  function login(password){
    if(password === ADMIN_PASSWORD){
      sessionStorage.setItem(KEYS.AUTH, '1');
      return true;
    }
    return false;
  }
  function isLoggedIn(){ return sessionStorage.getItem(KEYS.AUTH) === '1'; }
  function logout(){ sessionStorage.removeItem(KEYS.AUTH); }

  return {
    getProducts, getActiveProducts, getProduct, saveProduct, deleteProduct,
    getOrders, addOrder, updateOrderStatus, deleteOrder,
    getWishes, addWish, updateWishStatus, deleteWish,
    getStats, login, isLoggedIn, logout
  };
})();
