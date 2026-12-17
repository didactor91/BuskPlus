# Lente: security

Aplica a autenticación, cifrado, cabeceras y copias. Fuente: TDD §9.

- Nunca inventar criptografía: AES-256-GCM, nonce aleatorio de 12 bytes, AAD de contexto, argon2id, HMAC-SHA256.
- Claves fuera del repo y de la BD; rotación probada con datos reales de prueba.
- Probar: manipulación de ciphertext, clave incorrecta, sesión caducada, CSRF, fuerza bruta, IDOR.
- No registrar PII en logs ni informes.
- Entrega: tests negativos, nota de amenazas (3 líneas), instrucciones de custodia de claves para el humano.
