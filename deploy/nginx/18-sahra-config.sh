#!/bin/sh
# Runs inside the nginx image before it renders /etc/nginx/templates/*.template
# (the image's own 20-envsubst step). Picks HTTPS when a certificate exists.
set -eu

mkdir -p /etc/nginx/templates
rm -f /etc/nginx/templates/*.template

if [ "${SAHRA_TLS:-on}" = "off" ]; then
    echo "sahra: TLS off, serving plain HTTP"
    cp /etc/nginx/variants/http.conf.template /etc/nginx/templates/sahra.conf.template
    exit 0
fi

if [ -z "${DOMAIN:-}" ]; then
    echo "sahra: DOMAIN is not set (put it in .env.production)" >&2
    exit 1
fi

if [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
    echo "sahra: HTTPS for ${DOMAIN}"
    cp /etc/nginx/variants/https.conf.template /etc/nginx/templates/sahra.conf.template
    # certbot renews in its own container; reload now and then to pick up the new files.
    (while sleep 6h; do nginx -s reload; done) >/dev/null 2>&1 &
else
    echo "sahra: no certificate for ${DOMAIN} yet, serving HTTP only (run deploy/init-letsencrypt.sh)"
    cp /etc/nginx/variants/http.conf.template /etc/nginx/templates/sahra.conf.template
fi
