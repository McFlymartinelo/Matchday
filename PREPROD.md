# Préproduction Matchday

Instance isolée pour tester la refonte avec les **vraies données** (copie de la
base Turso de prod), accessible **uniquement par toi** via :

- `https://preprod.matchday.martylab.fr` (Cloudflare Tunnel → `172.17.0.1:3004`)
- une page de porte protégée par `PREPROD_GATE_PASSWORD` (cookie signé 30 jours)
- une allowlist de comptes `PREPROD_ALLOWED_EMAILS` (tes emails/pseudos)
- `noindex` + `robots.txt` bloqué
- base SQLite locale dédiée (volume `matchday_preprod_data`), jamais la base prod
- crons désactivés, aucune clé VAPID (aucune push vers les vrais appareils)

## 1. Première installation sur l'OCI

```bash
cd /srv/docker
git clone -b preprod https://github.com/McFlymartinelo/Matchday.git Matchday-preprod
cd Matchday-preprod
cp ../Matchday/.env .env.preprod
chmod 600 .env.preprod
nano .env.preprod
```

Dans `.env.preprod`, à partir du `.env` de prod :

| Variable | Valeur en préprod |
|---|---|
| `NODE_ENV` | `production` |
| `PREPROD` | `true` |
| `DISABLE_CRON` | `true` |
| `JWT_SECRET` | **nouvelle** valeur (`openssl rand -hex 32`) |
| `PREPROD_GATE_PASSWORD` | mot de passe de la page d'accès |
| `PREPROD_ALLOWED_EMAILS` | `ton@email.tld` (ou pseudo) |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | **vides** |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | **vides** |
| `NOTIFICATION_MORNING_ENABLED` | `false` |
| `BSD_API_TOKEN` / `SYNC_SECRET` | **vides** |
| `BSD_READ_TOKEN` | token BSD (celui de prod convient) : fiches club et onglets du match, sans sync |
| `SMTP_*` | recopier ceux de prod (pour recevoir ton OTP) |

Référence complète : `.env.preprod.example`.

## 2. Build + premier clonage des données réelles

```bash
sudo docker compose -f docker-compose.preprod.yml build
sudo bash scripts/preprod-refresh.sh
```

`preprod-refresh.sh` arrête la préprod, clone la base Turso de prod vers la base
SQLite locale du volume préprod (via `scripts/clone-preprod-db.js`), puis
redémarre. En cas d'échec, l'ancienne base préprod est conservée.

Rafraîchir les données plus tard (écrase les écritures faites en préprod) :

```bash
cd /srv/docker/Matchday-preprod
sudo bash scripts/preprod-refresh.sh
```

## 3. Cloudflare Tunnel

Dans le dashboard Cloudflare Zero Trust (tunnel existant, mode token) :
**Networks → Tunnels → (ton tunnel) → Public Hostname → Add a public hostname**

- Subdomain : `preprod.matchday`
- Domain : `martylab.fr`
- Service : `HTTP` → `172.17.0.1:3004`

(Laisser Cloudflare créer le CNAME. Si le tunnel est en config fichier locale,
ajouter la règle ingress `preprod.matchday.martylab.fr → http://172.17.0.1:3004`
avant le catch-all puis redémarrer `cloudflared`.)

Optionnel, encore plus verrouillé : créer une application **Cloudflare Access**
sur `preprod.matchday.martylab.fr` avec une policy « allow » sur ton email
(One-time PIN). La porte applicative reste active en dessous.

## 4. Mises à jour de la refonte

```bash
cd /srv/docker/Matchday-preprod
git pull
sudo docker compose -f docker-compose.preprod.yml up -d --build
```

## Vérifications

```bash
sudo docker ps --filter name=matchday-preprod
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3004/   # 200 (page de porte)
sudo docker logs --tail 50 matchday-preprod
```

La prod (`/srv/docker/Matchday`, conteneur `matchday`, port `3001`) n'est jamais
touchée par ces commandes.
