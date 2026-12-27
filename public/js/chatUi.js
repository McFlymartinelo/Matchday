import { chat, escapeHtml, showToast } from './api.js';
import { renderAvatarHtml } from './avatars.js';
import { chatDate } from './chatData.js';
import { CHAT_LIVE_HTML, liveChat } from './chatLive.js';
import { markChatSeen } from './chatUnread.js';
import { createChatDesk } from './desktopChat.js';
import { isDesktop, onDesktopChange } from './layout.js';

export const CHAT_REACTIONS = ['👍', '🔥', '😂', '🎯', '💪', '😱', '❤️', '🏆'];

function formatChatTime(iso) {
  return chatDate(iso)?.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) ?? '';
}

function reactionBar(messageId, reactions = [], myReactions = [], mine = false) {
  const counts = Object.fromEntries(reactions.map(r => [r.emoji, Number(r.count) || 0]));
  return `<div class="chat-reactions ${mine ? 'mine' : 'other'}">
    ${CHAT_REACTIONS.map(emoji => {
      const active = myReactions.includes(emoji);
      const count = counts[emoji] || 0;
      return `<button type="button" class="chat-react-btn ${active ? 'active' : ''}"
        data-msg="${messageId}" data-emoji="${emoji}" aria-label="Réagir ${emoji}">
        ${emoji}${count ? `<span class="chat-react-count">${count}</span>` : ''}
      </button>`;
    }).join('')}
  </div>`;
}

function messageHtml(m, userId) {
  const mine = m.user_id === userId;
  const time = formatChatTime(m.created_at);


  return `<div class="chat-msg ${mine ? 'mine' : 'other'}" data-chat-msg="${m.id}">
    ${!mine ? `<div class="chat-msg-head">
      <span class="chat-msg-avatar">${renderAvatarHtml(m.avatar, m.display_name, m.profile_color, 'sm')}</span>
      <span class="chat-msg-name">${escapeHtml(m.display_name)}</span>
      <span class="chat-msg-time">${time}</span>
    </div>` : ''}
    <div class="chat-bubble ${mine ? 'mine' : 'other'}">${escapeHtml(m.content)}</div>
    ${mine && time ? `<div class="chat-msg-time mine">${time}</div>` : ''}
    ${reactionBar(m.id, m.reactions, m.myReactions ?? [], mine)}
  </div>`;
}

/** Écran Chat affiché (pas le chat latéral de Matchs) : à redessiner si la fenêtre change de mise en page. */
let shownScreen = null;

/** @param poster  { mount, close } : le match à l'affiche à côté du chat, sur ordinateur seulement */
export async function renderChatPage(el, state, poster, draft = '') {
  const screen = shownScreen = { el, state, poster };
  poster.close();
  const messages = isDesktop() ? await chat.list(state.group.id) : null;
  if (shownScreen !== screen || !el.isConnected) return;
  if (messages && isDesktop()) {
    screen.desk = createChatDesk({ el, state, messages, reactions: CHAT_REACTIONS, draft, mountPoster: poster.mount });
    return;
  }
  await renderChatScreen(el, state);
  const input = el.querySelector('#chat-input');
  if (input && draft) input.value = draft;
}

if (typeof document !== 'undefined') {
  onDesktopChange(() => {
    const { el, state, poster, desk } = shownScreen ?? {};
    if (!el?.isConnected) return;
    const draft = el.querySelector('#chat-input')?.value ?? '';
    desk?.destroy();
    renderChatPage(el, state, poster, draft).catch(() => {});
  });
}

export async function renderChatScreen(el, state) {
  const groupId = state.group.id;
  const messages = await chat.list(groupId);
  if (!el.isConnected) return;

  el.innerHTML = `
    <div class="chat-screen">
      <div class="chat-header">
        <div class="chat-header-label">Chat du groupe</div>
        <div class="chat-header-title">${escapeHtml(state.group.name)}</div>
      </div>
      <div class="chat-msgs" id="chat-msgs"></div>
      ${CHAT_LIVE_HTML}
      <div class="chat-compose">
        <input id="chat-input" type="text" placeholder="Écrire un message…" maxlength="500" autocomplete="off">
        <button type="button" class="chat-send-btn" id="chat-send">Envoyer</button>
      </div>
    </div>`;

  const root = el.querySelector('.chat-screen');
  const box = root.querySelector('#chat-msgs');
  const input = root.querySelector('#chat-input');
  let busy = false;

  const live = liveChat({
    root,
    box,
    messages,
    me: state.user.id,
    load: () => chat.list(groupId),
    onSeen: id => markChatSeen(state.user.id, groupId, id),
    draw: (list) => {
      box.innerHTML = list.length
        ? list.map(m => messageHtml(m, state.user.id)).join('')
        : '<div class="empty-state chat-empty">Aucun message — lance la conversation !</div>';
    },
  });

  /** Une seule action à la fois ; la liste est relue ensuite, le champ de saisie ne bouge pas. */
  async function act(action, options) {
    if (busy) return;
    busy = true;
    live.touch();
    try {
      await action();
      await live.reload(options);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      busy = false;
    }
  }

  const send = () => {
    const text = input.value.trim();
    if (!text) return;
    act(async () => {
      await chat.send(groupId, text);
      // Ce qui a été tapé pendant l'envoi reste dans le champ.
      if (input.value.trim() === text) input.value = '';
    }, { follow: true });
  };

  root.querySelector('#chat-send').onclick = send;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); send(); }
  });
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('.chat-react-btn');
    if (btn) act(() => chat.react(groupId, Number(btn.dataset.msg), btn.dataset.emoji));
  });
}
