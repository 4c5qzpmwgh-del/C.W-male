/* ==========================================================================
   C.W male — 代購許願 (sourcing wishlist) form handling
   ========================================================================== */

document.addEventListener('DOMContentLoaded', ()=>{
  const form = document.getElementById('wishForm');
  if(!form) return;

  form.addEventListener('submit', (e)=>{
    e.preventDefault();

    const budgetMin = document.getElementById('wishBudgetMin').value;
    const budgetMax = document.getElementById('wishBudgetMax').value;

    CW_DB.addWish({
      itemName: document.getElementById('wishItem').value.trim(),
      referenceLink: document.getElementById('wishLink').value.trim(),
      size: document.getElementById('wishSize').value.trim(),
      budgetMin: budgetMin ? Number(budgetMin) : null,
      budgetMax: budgetMax ? Number(budgetMax) : null,
      contactName: document.getElementById('wishName').value.trim(),
      contactPhone: document.getElementById('wishPhone').value.trim(),
      contactLine: document.getElementById('wishLine').value.trim(),
      note: document.getElementById('wishNote').value.trim()
    });

    form.reset();
    document.getElementById('wishSuccess').style.display = 'block';
    CW_toast('代購許願已送出，我們將儘速回覆估價');
    setTimeout(()=>{
      document.getElementById('wishSuccess').scrollIntoView({behavior:'smooth', block:'center'});
    }, 50);
  });
});
