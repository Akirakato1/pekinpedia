export function installGameTooltips(descriptions, comparePatch) {
  const tooltip = document.createElement('div');
  const title = document.createElement('strong');
  const description = document.createElement('div');
  tooltip.id = 'game-tooltip';
  tooltip.className = 'game-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  description.className = 'game-tooltip-description';
  tooltip.append(title, description);

  let active;
  let gameText;
  const triggerOf = node => node?.closest?.('[data-tooltip-kind]');

  function dismiss() {
    active?.removeAttribute('aria-describedby');
    active = null;
    tooltip.hidden = true;
  }

  function position() {
    if (!active?.isConnected) return dismiss();
    const gap = 8;
    const { clientWidth, clientHeight } = document.documentElement;
    const { left, top, bottom, width } = active.getBoundingClientRect();
    if (bottom < 0 || top > clientHeight) return dismiss();
    const { offsetWidth, offsetHeight } = tooltip;
    const centered = left + (width - offsetWidth) / 2;
    const x = Math.max(gap, Math.min(centered, clientWidth - offsetWidth - gap));
    const below = bottom + gap;
    const y = below + offsetHeight <= clientHeight - gap ? below : Math.max(gap, top - offsetHeight - gap);
    tooltip.style.left = x + 'px';
    tooltip.style.top = y + 'px';
  }

  function describe() {
    if (!active) return;
    const { tooltipKind, tooltipId, tooltipPatch } = active.dataset;
    const versions = gameText?.[tooltipKind]?.[tooltipId];
    const entry = tooltipPatch
      ? versions?.findLast(version => comparePatch(version.fromPatch, tooltipPatch) <= 0)
      : versions?.at(-1);
    description.textContent = entry?.description || '';
    position();
  }

  function show(trigger) {
    if (trigger === active) return;
    dismiss();
    active = trigger;
    title.textContent = trigger.getAttribute('aria-label');
    trigger.setAttribute('aria-describedby', tooltip.id);
    (trigger.closest('dialog') || document.body).append(tooltip);
    tooltip.hidden = false;
    describe();
  }

  function enter(event) {
    const trigger = triggerOf(event.target);
    if (trigger && trigger !== triggerOf(event.relatedTarget)) show(trigger);
  }

  function leave(event) {
    if (active && triggerOf(event.target) === active && triggerOf(event.relatedTarget) !== active) dismiss();
  }

  document.addEventListener('pointerover', event => { if (event.pointerType !== 'touch') enter(event); });
  document.addEventListener('pointerout', leave);
  document.addEventListener('focusin', event => { if (event.target.matches(':focus-visible')) enter(event); });
  document.addEventListener('focusout', leave);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && active) {
      event.preventDefault();
      dismiss();
    }
  });
  window.addEventListener('resize', () => { if (active) position(); });
  document.addEventListener('scroll', () => {
    if (active?.matches(':focus-visible')) position();
    else dismiss();
  }, true);
  descriptions.then(value => {
    gameText = value;
    describe();
  });
  return dismiss;
}
