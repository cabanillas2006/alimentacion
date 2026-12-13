/**
 * Configuración de conexión a Supabase.
 *
 * Déjalo vacío para trabajar en modo local (los datos se guardan en el navegador).
 * Netlify publica este archivo tal cual: por eso aquí van la URL y la clave publishable.
 * Para conectar, copia los valores de tu proyecto:
 *   Supabase → Project Settings → API → Project URL y la clave "anon" / "publishable".
 *
 * La clave anon/publishable es pública por diseño: la seguridad la dan las políticas RLS
 * del script SQL. NUNCA pongas aquí la clave "service_role" o "secret".
 *
 * En Docker este archivo se genera solo a partir de SUPABASE_URL y SUPABASE_ANON_KEY (.env).
 */
window.NUTRI_CONFIG = {
  supabaseUrl: 'https://plhtdjyzzjqktvorscga.supabase.co',
  supabaseAnonKey: 'sb_publishable_enVSJq7WLeLvB67RApaj8w_6t3uWTTk'
};
