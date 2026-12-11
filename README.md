# WebPay Backend
API backend para la integración de pagos con WebPay (Transbank).

## Tecnologías utilizadas
-  **Bun**

-  **TypeScript**

-  **Express**

-  **Transbank SDK**

-  **Redis**

## Cómo levantar el proyecto
### Pasos

1. Instalar las dependencias:

```bash
bun install
```

2. Crear el archivo de variables de entorno a partir del ejemplo y completar los datos:

Variables principales:

-  `TBK_API_KEY_ID`: Código de comercio / API Key ID de Transbank (No es necesario si no se lleva a producción)

-  `TBK_API_KEY_SECRET`: API Key Secret de Transbank (No es necesario si no se lleva a producción)

-  `REDIRECT_URL`: URL de retorno del frontend (ej. `http://localhost:5173/pago`)

-  `REDIS_URL`: URL de conexión a Redis

-  `PORT`  *(opcional)*: Puerto del servidor (por defecto `4090`)

-  `FRONTEND_URL` : Origen permitido por CORS (por defecto `http://localhost:5173`)

3. Iniciar el servidor en modo desarrollo:

```bash
bun run dev
```
El servidor quedará disponible en `http://localhost:4090`.
