#!/usr/bin/env bash
# Rafraîchit la base de préprod en clonant la base Turso de production.
# Usage (depuis la racine du dépôt préprod) :
#   sudo bash scripts/preprod-refresh.sh [chemin/vers/.env.de.prod]
# Par défaut : ../Matchday/.env
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SOURCE_ENV="${1:-../Matchday/.env}"
if [ ! -f "$SOURCE_ENV" ]; then
  echo "Fichier .env de prod introuvable : $SOURCE_ENV" >&2
  exit 1
fi
if [ ! -f ".env.preprod" ]; then
  echo ".env.preprod introuvable dans $ROOT" >&2
  exit 1
fi

read_env_value() {
  local key="$1"
  grep -E "^${key}=" "$SOURCE_ENV" | tail -n 1 | cut -d= -f2- | tr -d '\r'
}

SRC_URL="$(read_env_value TURSO_DATABASE_URL)"
SRC_TOKEN="$(read_env_value TURSO_AUTH_TOKEN)"
if [ -z "$SRC_URL" ]; then
  echo "TURSO_DATABASE_URL absent de $SOURCE_ENV" >&2
  exit 1
fi

COMPOSE=(docker compose -f docker-compose.preprod.yml)

echo "→ Build de l'image préprod..."
"${COMPOSE[@]}" build matchday-preprod

echo "→ Arrêt de la préprod..."
"${COMPOSE[@]}" stop matchday-preprod >/dev/null 2>&1 || true

echo "→ Clonage des données prod → préprod..."
if ! "${COMPOSE[@]}" run --rm --no-deps -T \
  -e PREPROD_SOURCE_URL="$SRC_URL" \
  -e PREPROD_SOURCE_TOKEN="$SRC_TOKEN" \
  matchday-preprod node scripts/clone-preprod-db.js; then
  echo "Échec du clonage — redémarrage de la préprod avec sa base précédente." >&2
  "${COMPOSE[@]}" up -d matchday-preprod || true
  exit 1
fi

echo "→ Redémarrage de la préprod..."
"${COMPOSE[@]}" up -d matchday-preprod
echo "✓ Préprod prête."
