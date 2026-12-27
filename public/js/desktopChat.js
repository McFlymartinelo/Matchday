/**
 * Écran Chat sur grand écran : la conversation sur une ligne du temps à gauche, le prochain match
 * à pronostiquer à l'affiche à droite (monté par `mountPoster`, voir matchesUi.js).
 */
import { chat, escapeHtml, showToast } from './api.js';
import { inkOn } from './clubColors.js';
import { memberColor } from './desktopMatches.js';
import { chatDate, chatDays } from './chatData.js';
import { CHAT_LIVE_HTML, liveChat } from './chatLive.js';
import { markChatSeen } from './chatUnread.js';

/** Corail de la marque : la couleur du joueur connecté. */
const MY_COLOR = '#FF4F6E';

/**
 * @param ctx.messages     messages, du plus ancien au plus récent
 * @param ctx.reactions    émojis proposés
 * @param ctx.draft        message commencé avant un changement de mise en page
 * @param ctx.mountPoster  (el, state) => Promise<boolean> : faux si aucun match à montrer
 */
export function createChatDesk({ el, state, messages, reactions, draft = '', mountPoster }) {
  const groupId = state.group.id;
  const me = Number(state.user?.id);
  const players = state.group.members?.length ?? 0;
  /** Message dont le choix d'émojis est ouvert. */
  let picking = null;
  let busy = false;

  function reactionsHtml(m) {
    const mine = m.myReactions ?? [];
    const button = (emoji, count) => `<button type="button" data-chat-react="${emoji}" aria-pressed="${mine.includes(emoji)}" aria-label="Réagir ${emoji}${count ? `, ${count}` : ''}">${emoji}${count ? `<b>${count}</b>` : ''}</button>`;
    const given = reactions.map(e => [e, Number(m.reactions?.find(r => r.emoji === e)?.count) || 0]).filter(([, n]) => n);
    const open = picking === m.id;
    return `<div class="talk-reactions">${open ? '' : given.map(([e, n]) => button(e, n)).join('')}
      ${open ? `<span class="talk-picker" role="group" aria-label="Choisir une réaction">${reactions.map(e => button(e, given.find(g => g[0] === e)?.[1])).join('')}</span>` : ''}
      <button type="button" class="talk-react" data-chat-pick aria-expanded="${open}">${open ? 'Fermer' : 'Réagir'}</button></div>`;
  }

  function messageHtml(m) {
    const mine = Number(m.user_id) === me;
    const color = mine ? MY_COLOR : memberColor({ profileColor: m.profile_color });
    const time = chatDate(m.created_at)?.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) ?? '';
    return `<li class="talk-msg${mine ? ' is-me' : ''}" data-chat-msg="${m.id}" style="--c:${color};--c-ink:${inkOn(color)}">
      <time>${time}</time>
      <div><p><b>${mine ? 'Toi' : escapeHtml(m.display_name)}</b>${escapeHtml(m.content)}</p>${reactionsHtml(m)}</div>
    </li>`;
  }

  function draw(messages) {
    el.querySelector('.talk-list').innerHTML = messages.length
      ? chatDays(messages).map(d => `<section><h3>${escapeHtml(d.label)}</h3><ol>${d.messages.map(messageHtml).join('')}</ol></section>`).join('')
      : '<p class="talk-empty">Aucun message pour l\'instant. Lance la conversation !</p>';
  }

  async function send(e) {
    e.preventDefault();
    const input = el.querySelector('#chat-input');
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true;
    live.touch();
    try {
      await chat.send(groupId, text);
      // Ce qui a été tapé pendant l'envoi reste dans le champ.
      if (input.value.trim() === text) input.value = '';
      await live.reload({ follow: true });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      busy = false;
    }
  }

  /** Ouvre ou ferme le choix d'émojis, puis rend le focus au message. */
  function pick(id, focusId = id) {
    picking = id;
    live.redraw();
    const row = el.querySelector(`[data-chat-msg="${focusId}"]`);
    row?.scrollIntoView({ block: 'nearest' });
    row?.querySelector(id ? '.talk-picker button' : '[data-chat-pick]')?.focus({ preventScroll: true });
  }

  async function onClick(e) {
    const id = Number(e.target.closest('[data-chat-msg]')?.dataset.chatMsg);
    if (!id) return;
    if (e.target.closest('[data-chat-pick]')) { pick(picking === id ? null : id, id); return; }
    const emoji = e.target.closest('[data-chat-react]')?.dataset.chatReact;
    if (!emoji || busy) return;
    busy = true;
    live.touch();
    try {
      await chat.react(groupId, id, emoji);
      await live.reload();
      if (el.isConnected) pick(null, id);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      busy = false;
    }
  }

  function onKeydown(e) {
    if (e.key !== 'Escape' || !picking) return;
    e.preventDefault();
    pick(null, picking);
  }

  el.classList.add('desk', 'is-chat');
  el.innerHTML = `<section class="talk" aria-label="Chat du groupe">
      <h2>${escapeHtml(state.group.name)}</h2>
      ${players ? `<p class="talk-sub">${players} joueur${players > 1 ? 's' : ''}</p>` : ''}
      <div class="talk-list" tabindex="0" role="group" aria-label="Messages"></div>
      ${CHAT_LIVE_HTML}
      <form class="talk-send">
        <input id="chat-input" type="text" placeholder="Écrire un message…" aria-label="Écrire un message" maxlength="500" autocomplete="off">
        <button type="submit" class="desk-next">Envoyer</button>
      </form>
    </section>
    <section class="chat-next" aria-label="Match à l'affiche"></section>`;
  el.querySelector('#chat-input').value = draft;
  const talk = el.querySelector('.talk');
  talk.addEventListener('click', onClick);
  talk.addEventListener('keydown', onKeydown);
  el.querySelector('.talk-send').addEventListener('submit', send);
  const live = liveChat({
    root: talk, box: talk.querySelector('.talk-list'), messages, me, draw, load: () => chat.list(groupId),
    onSeen: id => markChatSeen(me, groupId, id),
  });

  // Sans match à montrer, la conversation prend toute la place.
  const poster = el.querySelector('.chat-next');
  mountPoster(poster, state).catch(() => false).then((shown) => { if (!shown) poster.hidden = true; });

  return {
    destroy() { el.classList.remove('desk', 'is-chat'); },
  };
}
