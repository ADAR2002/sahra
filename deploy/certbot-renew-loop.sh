#!/bin/sh
# The certbot container's main loop: try to renew twice a day. certbot only
# actually renews a certificate within 30 days of it expiring.
trap exit TERM
while :; do
    certbot renew --webroot -w /var/www/certbot --quiet
    sleep 12h &
    wait $!
done
