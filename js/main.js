/* ==========================================================================
   C.W male — shared front-end behaviour (nav, header scroll, reveal, LINE)
   ========================================================================== */

(function(){
  // header scroll state
  const header = document.querySelector('.site-header');
  function onScroll(){
    if(!header) return;
    if(window.scrollY > 40){ header.classList.add('scrolled'); }
    else{ header.classList.remove('scrolled'); }
  }
  window.addEventListener('scroll', onScroll, {passive:true});
  onScroll();

  // mobile nav toggle
  const burger = document.querySelector('.burger');
  const mobileNav = document.querySelector('.mobile-nav');
  if(burger && mobileNav){
    burger.addEventListener('click', ()=>{
      mobileNav.classList.toggle('open');
    });
    mobileNav.querySelectorAll('a').forEach(a=>{
      a.addEventListener('click', ()=> mobileNav.classList.remove('open'));
    });
  }

  // scroll reveal
  const revealEls = document.querySelectorAll('[data-reveal]');
  if('IntersectionObserver' in window && revealEls.length){
    const io = new IntersectionObserver((entries)=>{
      entries.forEach(entry=>{
        if(entry.isIntersecting){
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      });
    }, { threshold:.15 });
    revealEls.forEach(el=> io.observe(el));
  } else {
    revealEls.forEach(el=> el.classList.add('in'));
  }

  // toast helper, exposed globally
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
    toast._t = setTimeout(()=> toast.classList.remove('show'), 3200);
  };

  // generic modal helpers, exposed globally
  window.CW_openModal = function(id){
    const el = document.getElementById(id);
    if(el) el.classList.add('open');
  };
  window.CW_closeModal = function(id){
    const el = document.getElementById(id);
    if(el) el.classList.remove('open');
  };
  document.querySelectorAll('.modal-overlay').forEach(overlay=>{
    overlay.addEventListener('click', (e)=>{
      if(e.target === overlay) overlay.classList.remove('open');
    });
  });
})();
