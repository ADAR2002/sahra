#!/bin/sh
# First HTTPS certificate for a fresh server. Run once, from the repo root:
#   sh deploy/init-letsencrypt.sh            (real certificate)
#   STAGING=1 sh deploy/init-letsencrypt.sh  (a test certificate first, if you like)
# By running it you accept the Let's Encrypt subscriber agreement.
set -eu

ENV_FILE=.env.production
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE (copy .env.production.example)"; exit 1; }

get() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }
DOMAIN=$(get DOMAIN)
EMAIL=$(get LETSENCRYPT_EMAIL)
if [ -z "$DOMAIN" ] || [ -z "$EMAIL" ]; then
    echo "Set DOMAIN and LETSENCRYPT_EMAIL in $ENV_FILE"
    exit 1
fi

dc() { docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" "$@"; }

echo "1/3 Starting everything (nginx serves plain HTTP until there is a certificate)..."
dc up -d --build

echo "2/3 Asking Let's Encrypt for a certificate for $DOMAIN..."
dc run --rm --entrypoint certbot certbot certonly \
    --webroot -w /var/www/certbot \
    -d "$DOMAIN" --email "$EMAIL" \
    --agree-tos --no-eff-email --non-interactive \
    ${STAGING:+--staging}

echo "3/3 Restarting nginx with HTTPS..."
dc restart web

echo "Done: https://$DOMAIN"
