#!/bin/sh
# uso: ./versao.sh 2.52.0  — troca a versão do app, das importações (?v=) e do cache do service worker
V="$1"; [ -z "$V" ] && { echo "informe a versão"; exit 1; }
sed -i -E "s/const VERSAO = '[^']+'/const VERSAO = '$V'/" js/app.js
sed -i -E "s#\.js\?v=[0-9.]+'#.js?v=$V'#g" js/*.js
sed -i -E "s#js/app\.js(\?v=[0-9.]+)?\"#js/app.js?v=$V\"#" index.html
N=$(grep -o "anita-v[0-9]*" sw.js | head -1 | tr -dc 0-9); sed -i "s/anita-v$N/anita-v$((N+1))/" sw.js
echo "versão $V, cache anita-v$((N+1))"
