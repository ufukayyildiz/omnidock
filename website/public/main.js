const screens = {
  mail: ['/site/assets/omnidock-mail.png', 'OmniDock email workspace with shared navigation for email, storage and conversions'],
  conversions: ['/site/assets/omnidock-conversions.png', 'OmniDock conversion dashboard with event status, delivery activity and source setup']
};
document.querySelectorAll('[data-screen]').forEach(button => button.addEventListener('click', () => {
  const screen = screens[button.dataset.screen]; if (!screen) return;
  const image = document.querySelector('#product-screen'); image.src = screen[0]; image.alt = screen[1];
  document.querySelectorAll('[data-screen]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
}));
