#!/bin/sh
# Genera config.js a partir de las variables de entorno del contenedor.
# Si SUPABASE_URL o SUPABASE_ANON_KEY no están definidas, se deja el config.js
# incluido en la imagen (modo local).
set -eu

TARGET=/usr/share/nginx/html/config.js

if [ -n "${SUPABASE_URL:-}" ] && [ -n "${SUPABASE_ANON_KEY:-}" ]; then
  # Escapar comillas simples y barras invertidas para que el JS sea válido.
  url=$(printf '%s' "$SUPABASE_URL" | sed "s/\\\\/\\\\\\\\/g; s/'/\\\\'/g")
  key=$(printf '%s' "$SUPABASE_ANON_KEY" | sed "s/\\\\/\\\\\\\\/g; s/'/\\\\'/g")
  printf "window.NUTRI_CONFIG = {\n  supabaseUrl: '%s',\n  supabaseAnonKey: '%s'\n};\n" "$url" "$key" > "$TARGET"
  echo "NutriRación: config.js generado (Supabase: $SUPABASE_URL)"
else
  echo "NutriRación: sin SUPABASE_URL/SUPABASE_ANON_KEY, modo local"
fi
