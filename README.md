# NutriRación Pro

Formulador de raciones a mínimo costo para animales de producción (bovinos, porcinos, aves, ovinos).

## Ejecutar con Docker

```powershell
docker compose up -d --build
```

Abre http://localhost:8080. Sin más configuración funciona en **modo local**: los datos se guardan en el navegador.

## Conectar con Supabase

1. Crea un proyecto en https://supabase.com.
2. Crea las tablas: en **SQL Editor** pega y ejecuta
   [supabase/migrations/20261212000000_nutriracion.sql](supabase/migrations/20261212000000_nutriracion.sql).
   También puedes usar la CLI: `npx supabase link --project-ref <ref>` y luego `npx supabase db push`.
3. Copia `.env.example` a `.env` y completa `SUPABASE_URL` y `SUPABASE_ANON_KEY`
   (Project Settings → API). Usa la clave **anon / publishable**, nunca la `service_role`.
4. `docker compose up -d --build` y entra con **Iniciar sesión → Crear cuenta**.

Sin Docker, escribe los mismos valores en [config.js](config.js).

### Qué guarda la base de datos

| Tabla | Contenido | Acceso |
|---|---|---|
| `nutrientes`, `perfiles_especie`, `requerimientos`, `ingredientes_base`, `mezcla_base` | Catálogo de referencia | Lectura pública |
| `ingredientes` | Banco de ingredientes de cada usuario (se copia del catálogo en su primer ingreso) | Solo su dueño (RLS) |
| `raciones` | Fórmulas guardadas | Solo su dueño (RLS) |

## Archivos

- `index.html`, `styles.css`: interfaz.
- `app.js`: lógica de la interfaz.
- `solver.js`: evaluación nutricional, optimizador Simplex y cuadrado de Pearson.
- `data.js`: catálogo local (se usa si no hay Supabase).
- `db.js`: guardado local o en Supabase.
- `config.js`: conexión a Supabase. En Docker se genera desde `.env`.
