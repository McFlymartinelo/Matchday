/** Date d'un message ; SQLite renvoie « AAAA-MM-JJ HH:MM:SS » en temps universel. */
export function chatDate(value) {
  if (!value) return null;
  const raw = String(value).includes('T') ? value : `${String(value).replace(' ', 'T')}Z`;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

const sameDay = (a, b) => a.toDateString() === b.toDateString();

function dayLabel(date, now) {
  if (sameDay(date, now)) return "Aujourd'hui";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Hier';
  const s = date.toLocaleDateString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
  return s[0].toUpperCase() + s.slice(1);
}

/** Messages (du plus ancien au plus récent) regroupés par jour ; sans date, ils suivent le précédent. */
export function chatDays(messages, now = new Date()) {
  const days = [];
  for (const m of messages) {
    const label = chatDate(m.created_at) ? dayLabel(chatDate(m.created_at), now) : days.at(-1)?.label ?? '';
    if (days.at(-1)?.label !== label) days.push({ label, messages: [] });
    days.at(-1).messages.push(m);
  }
  return days;
}
