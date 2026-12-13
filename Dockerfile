FROM nginx:1.27-alpine

# Configuración de Nginx
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Script que genera config.js desde SUPABASE_URL / SUPABASE_ANON_KEY al arrancar
COPY docker/40-nutri-config.sh /docker-entrypoint.d/40-nutri-config.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-nutri-config.sh \
 && chmod +x /docker-entrypoint.d/40-nutri-config.sh

# Archivos estáticos de NutriRación Pro
COPY index.html styles.css favicon.svg config.js data.js solver.js db.js app.js /usr/share/nginx/html/

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
