/**
 * Chat vivant : relit la conversation tant qu'elle est à l'écran et redessine sa liste quand elle
 * change, sans déplacer la lecture. Commun au chat mobile, au chat latéral et à l'écran ordinateur.
 */
import { escapeHtml } from './api.js';

const POLL_MS = 5_000;
/** Conversation calme depuis un moment : on demande moins souvent. */
const QUIET_AFTER_MS = 3 * 60_000;
const QUIET_POLL_MS = 20_000;
/** À moins de cette distance du bas, on suit la conversation. */
const END_PX = 60;

export function pollDelay(quietMs) {
  return quietMs < QUIET_AFTER_MS ? POLL_MS : QUIET_POLL_MS;
}

/** Change dès que la conversation affichée doit changer : message, réaction, pseudo, couleur ou avatar. */
export function chatSignature(messages) {
  return JSON.stringify(messages.map(m => [m.id, m.display_name, m.avatar, m.profile_color,
    (m.reactions ?? []).map(r => `${r.emoji}${r.count}`).sort(), [...(m.myReactions ?? [])].sort()]));
}

/** Messages des autres arrivés depuis la dernière lecture. */
export function newFromOthers(before, after, me) {
  const last = Math.max(0, ...before.map(m => Number(m.id)));
  return after.filter(m => Number(m.id) > last && Number(m.user_id) !== Number(me));
}

/** À placer juste avant le champ de saisie. */
export const CHAT_LIVE_HTML = `<button type="button" class="chat-new" data-chat-new hidden></button>
  <p class="sr-only" role="status" data-chat-status></p>`;

/**
 * @param ctx.root      contient la liste, le champ et CHAT_LIVE_HTML
 * @param ctx.box       liste qui défile ; chaque message y porte `data-chat-msg`
 * @param ctx.messages  messages déjà lus, du plus ancien au plus récent
 * @param ctx.load      () => Promise<messages>
 * @param ctx.draw      (messages) => void : remplit la liste
 * @param ctx.onSeen    (id) => void : conversation lue jusqu'à ce message
 */
export function liveChat({ root, box, messages, me, load, draw, onSeen }) {
  const jump = root.querySelector('[data-chat-new]');
  const status = root.querySelector('[data-chat-status]');
  let unseen = 0;
  /** Une lecture partie avant un envoi ou une réaction est périmée. */
  let version = 0;
  let lastChange = Date.now();
  let timer = 0;

  const atEnd = () => box.scrollHeight - box.scrollTop - box.clientHeight < END_PX;

  function setUnseen(n) {
    unseen = n;
    jump.hidden = !n;
    jump.textContent = n > 1 ? `${n} nouveaux messages` : 'Nouveau message';
  }

  function seen() {
    onSeen(Math.max(0, ...messages.map(m => Number(m.id))));
  }

  function toEnd() {
    box.scrollTop = box.scrollHeight;
    setUnseen(0);
    seen();
  }

  /** Redessine en gardant le message lu à sa place et le clavier sur le même bouton. */
  function redraw() {
    const top = box.getBoundingClientRect().top;
    const anchor = [...box.querySelectorAll('[data-chat-msg]')].find(n => n.getBoundingClientRect().bottom > top);
    const offset = anchor?.getBoundingClientRect().top;
    const { scrollTop } = box;
    const focused = box.contains(document.activeElement) && document.activeElement !== box ? document.activeElement : null;
    const row = focused?.closest('[data-chat-msg]');
    const rank = row ? [...row.querySelectorAll('button')].indexOf(focused) : -1;

    draw(messages);

    const find = id => box.querySelector(`[data-chat-msg="${id}"]`);
    const same = anchor && find(anchor.dataset.chatMsg);
    box.scrollTop = scrollTop;
    if (same) box.scrollTop += same.getBoundingClientRect().top - offset;
    if (rank >= 0) find(row.dataset.chatMsg)?.querySelectorAll('button')[rank]?.focus({ preventScroll: true });
  }

  function apply(fresh, follow) {
    const arrived = newFromOthers(messages, fresh, me);
    const end = follow || atEnd();
    messages = fresh;
    lastChange = Date.now();
    redraw();
    if (end) toEnd();
    else if (arrived.length) setUnseen(unseen + arrived.length);
    if (arrived.length) status.innerHTML = arrived.map(m => escapeHtml(`${m.display_name} : ${m.content}`)).join('<br>');
  }

  /** Après un envoi ou une réaction. */
  async function reload({ follow = false } = {}) {
    version += 1;
    const fresh = await load();
    if (box.isConnected) apply(fresh, follow);
  }

  async function poll() {
    const asked = version;
    const fresh = await load();
    if (!box.isConnected || asked !== version) return;
    if (chatSignature(fresh) !== chatSignature(messages)) apply(fresh, false);
  }

  function schedule(delay = pollDelay(Date.now() - lastChange)) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!box.isConnected) { document.removeEventListener('visibilitychange', onVisible); return; }
      // Onglet caché ou chat latéral replié : rien à relire.
      if (!document.hidden && box.offsetParent) await poll().catch(() => {}); // réseau coupé : on réessaie au tour suivant
      schedule();
    }, delay);
  }

  function onVisible() {
    if (!document.hidden) schedule(0);
  }

  jump.onclick = () => { toEnd(); root.querySelector('#chat-input')?.focus({ preventScroll: true }); };
  box.addEventListener('scroll', () => { if (unseen && atEnd()) { setUnseen(0); seen(); } });
  document.addEventListener('visibilitychange', onVisible);
  draw(messages);
  toEnd();
  schedule();

  return {
    reload,
    redraw,
    /** Une action va changer la conversation : les lectures en cours ne comptent plus. */
    touch() { version += 1; },
  };
}
